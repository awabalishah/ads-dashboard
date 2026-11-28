import { sql } from "drizzle-orm";
import { db } from "@/db";
import { isNetworkPlatform, type AdPlatform } from "@/lib/platforms";
import type { CampaignSnapshot } from "./plan";

function rowsOf(res: { rows?: unknown[] } | unknown[]): unknown[] {
  if (Array.isArray(res)) return res;
  return res.rows ?? [];
}

/**
 * Campaign totals for the edit plan, from the table that platform already
 * writes. The campaign must exist on this client — the apply route refuses an
 * id that is not in this result.
 */
export async function loadEditCampaigns(
  clientId: string,
  platform: AdPlatform,
  startKey: string,
  endKey: string,
): Promise<CampaignSnapshot[]> {
  const res = isNetworkPlatform(platform)
    ? await db.execute(sql`
        SELECT campaign_id AS id,
               MAX(campaign_name) AS name,
               MAX(account_id) AS account,
               COALESCE(SUM(spend), 0)::float AS spend,
               COALESCE(SUM(impressions), 0)::float AS impressions,
               COALESCE(SUM(clicks), 0)::float AS clicks,
               COALESCE(SUM(conversions), 0)::float AS conversions
        FROM network_daily_metrics
        WHERE client_id = ${clientId}
          AND network = ${platform}
          AND date >= ${startKey} AND date <= ${endKey}
          AND campaign_id <> ''
        GROUP BY campaign_id
      `)
    : platform === "google"
      ? await db.execute(sql`
          SELECT google_campaign_id AS id,
                 MAX(campaign_name) AS name,
                 MAX(customer_id) AS account,
                 COALESCE(SUM(spend), 0)::float AS spend,
                 COALESCE(SUM(impressions), 0)::float AS impressions,
                 COALESCE(SUM(clicks), 0)::float AS clicks,
                 COALESCE(SUM(conversions), 0)::float AS conversions
          FROM google_daily_metrics
          WHERE client_id = ${clientId}
            AND date >= ${startKey} AND date <= ${endKey}
            AND google_campaign_id <> ''
          GROUP BY google_campaign_id
        `)
      : platform === "tiktok"
        ? await db.execute(sql`
            SELECT tiktok_campaign_id AS id,
                   MAX(campaign_name) AS name,
                   MAX(advertiser_id) AS account,
                   COALESCE(SUM(spend), 0)::float AS spend,
                   COALESCE(SUM(impressions), 0)::float AS impressions,
                   COALESCE(SUM(clicks), 0)::float AS clicks,
                   COALESCE(SUM(conversions), 0)::float AS conversions
            FROM tiktok_daily_metrics
            WHERE client_id = ${clientId}
              AND date >= ${startKey} AND date <= ${endKey}
              AND tiktok_campaign_id <> ''
            GROUP BY tiktok_campaign_id
          `)
        : await db.execute(sql`
            SELECT meta_campaign_id AS id,
                   MAX(campaign_name) AS name,
                   '' AS account,
                   COALESCE(SUM(spend), 0)::float AS spend,
                   COALESCE(SUM(impressions), 0)::float AS impressions,
                   COALESCE(SUM(clicks_all), 0)::float AS clicks,
                   COALESCE(SUM(leads_total), 0)::float AS conversions
            FROM fb_daily_metrics
            WHERE client_id = ${clientId}
              AND level = 'campaign'
              AND date >= ${startKey} AND date <= ${endKey}
              AND meta_campaign_id <> ''
            GROUP BY meta_campaign_id
          `);

  return rowsOf(res as { rows?: unknown[] }).map((raw) => {
    const r = raw as Record<string, unknown>;
    return {
      campaignId: String(r.id ?? ""),
      campaignName: r.name == null ? null : String(r.name),
      accountId: r.account == null ? "" : String(r.account),
      spend: Number(r.spend) || 0,
      impressions: Number(r.impressions) || 0,
      clicks: Number(r.clicks) || 0,
      conversions: Number(r.conversions) || 0,
    };
  });
}
