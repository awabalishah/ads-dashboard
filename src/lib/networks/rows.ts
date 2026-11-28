/**
 * One campaign-day, after a network's own response has been translated.
 * Spend is in the account currency, never micro-units.
 */
export interface NetworkDay {
  campaignId: string;
  campaignName: string | null;
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
}

export interface NetworkAccount {
  id: string;
  name: string | null;
  currency: string | null;
  timezone: string | null;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/** Snapchat reports spend in micro-currency. */
export function fromMicros(v: unknown): number {
  return num(v) / 1_000_000;
}

function dayKey(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/**
 * Snapchat `GET /v1/adaccounts/{id}/stats?granularity=DAY&breakdown=campaign`.
 * Account-level stats are spend-only; the campaign breakdown carries the rest.
 * `spend` is micro-currency.
 */
export function parseSnapchatStats(body: unknown): NetworkDay[] {
  const root = body as { timeseries_stats?: unknown };
  const blocks = Array.isArray(root?.timeseries_stats) ? root.timeseries_stats : [];
  const out: NetworkDay[] = [];
  for (const block of blocks) {
    const stat = (block as { timeseries_stat?: { id?: unknown; timeseries?: unknown } })
      .timeseries_stat;
    const campaignId = typeof stat?.id === "string" ? stat.id : "";
    const series = Array.isArray(stat?.timeseries) ? stat.timeseries : [];
    for (const point of series) {
      const p = point as { start_time?: unknown; stats?: Record<string, unknown> };
      const date = dayKey(p.start_time);
      if (!date) continue;
      const s = p.stats ?? {};
      out.push({
        campaignId,
        campaignName: null,
        date,
        impressions: num(s.impressions),
        clicks: num(s.swipes),
        spend: fromMicros(s.spend),
        conversions: num(s.conversion_purchases) + num(s.conversion_sign_ups),
      });
    }
  }
  return out;
}

/** LinkedIn `adAnalytics` elements. `costInLocalCurrency` is already currency units. */
export function parseLinkedinAnalytics(body: unknown): NetworkDay[] {
  const elements = (body as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) return [];
  const out: NetworkDay[] = [];
  for (const el of elements) {
    const row = el as {
      costInLocalCurrency?: unknown;
      impressions?: unknown;
      clicks?: unknown;
      externalWebsiteConversions?: unknown;
      dateRange?: { start?: { year?: number; month?: number; day?: number } };
      pivotValues?: unknown[];
    };
    const start = row.dateRange?.start;
    if (!start?.year || !start.month || !start.day) continue;
    const date = `${start.year}-${String(start.month).padStart(2, "0")}-${String(start.day).padStart(2, "0")}`;
    const pivot = Array.isArray(row.pivotValues) ? row.pivotValues[0] : null;
    const campaignId = typeof pivot === "string" ? pivot.split(":").pop() ?? pivot : "";
    out.push({
      campaignId,
      campaignName: null,
      date,
      impressions: num(row.impressions),
      clicks: num(row.clicks),
      spend: num(row.costInLocalCurrency),
      conversions: num(row.externalWebsiteConversions),
    });
  }
  return out;
}

/** Pinterest campaign analytics rows. `SPEND_IN_DOLLAR` is already currency. */
export function parsePinterestAnalytics(body: unknown): NetworkDay[] {
  const rows = Array.isArray(body) ? body : (body as { items?: unknown })?.items;
  if (!Array.isArray(rows)) return [];
  const out: NetworkDay[] = [];
  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const date = dayKey(row.DATE ?? row.date);
    if (!date) continue;
    const id = row.CAMPAIGN_ID ?? row.campaign_id;
    out.push({
      campaignId: id == null ? "" : String(id),
      campaignName: typeof row.CAMPAIGN_NAME === "string" ? row.CAMPAIGN_NAME : null,
      date,
      impressions: num(row.IMPRESSION ?? row.impressions),
      clicks: num(row.CLICKTHROUGH ?? row.clicks),
      spend: num(row.SPEND_IN_DOLLAR ?? row.spend),
      conversions: num(row.TOTAL_CONVERSIONS ?? row.conversions),
    });
  }
  return out;
}

/**
 * Reddit `POST /ad_accounts/{id}/reports`. Metrics sit on `data.metrics` or
 * the row itself. `SPEND` is currency micros.
 */
export function parseRedditReport(body: unknown): NetworkDay[] {
  const data = (body as { data?: { metrics?: unknown } })?.data;
  const rows = Array.isArray(data?.metrics)
    ? data.metrics
    : Array.isArray((body as { data?: unknown }).data)
      ? (body as { data: unknown[] }).data
      : [];
  const out: NetworkDay[] = [];
  for (const raw of rows) {
    const row = raw as Record<string, unknown>;
    const date = dayKey(row.date ?? row.DATE);
    if (!date) continue;
    const id = row.campaign_id ?? row.CAMPAIGN_ID;
    out.push({
      campaignId: id == null ? "" : String(id),
      campaignName: null,
      date,
      impressions: num(row.impressions ?? row.IMPRESSIONS),
      clicks: num(row.clicks ?? row.CLICKS),
      spend: fromMicros(row.spend ?? row.SPEND),
      conversions: num(row.conversion_purchase_clicks ?? row.conversions ?? 0),
    });
  }
  return out;
}

function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function asSeries(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v == null ? [] : [v];
}

/**
 * X stats for a window. DAY granularity returns one array entry per day,
 * starting at `start`. `billed_charge_local_micro` is micro-currency.
 */
export function parseXStats(body: unknown, start: string): NetworkDay[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const out: NetworkDay[] = [];
  for (const entity of data) {
    const row = entity as { id?: unknown; id_data?: Array<{ metrics?: Record<string, unknown> }> };
    const metrics = row.id_data?.[0]?.metrics ?? {};
    const impressions = asSeries(metrics.impressions);
    const clicks = asSeries(metrics.url_clicks ?? metrics.clicks);
    const charges = asSeries(metrics.billed_charge_local_micro);
    const conversions = asSeries(metrics.conversion_purchases ?? metrics.conversion_sign_ups);
    const len = Math.max(impressions.length, clicks.length, charges.length, 1);
    for (let i = 0; i < len; i++) {
      out.push({
        campaignId: row.id == null ? "" : String(row.id),
        campaignName: null,
        date: addDays(start, i),
        impressions: num(impressions[i]),
        clicks: num(clicks[i]),
        spend: fromMicros(charges[i]),
        conversions: num(conversions[i]),
      });
    }
  }
  return out;
}
