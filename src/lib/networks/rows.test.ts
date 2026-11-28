import { describe, expect, it } from "vitest";
import { parseLinkedinAnalytics, parseRedditReport, parseSnapchatStats, parseXStats } from "./rows";

describe("network stat parsers", () => {
  it("turns Snapchat micro-spend into currency and swipes into clicks", () => {
    const rows = parseSnapchatStats({
      timeseries_stats: [
        {
          timeseries_stat: {
            id: "camp-1",
            timeseries: [
              { start_time: "2026-08-01T00:00:00.000-07:00", stats: { impressions: 1000, swipes: 25, spend: 5_000_000 } },
            ],
          },
        },
      ],
    });
    expect(rows).toEqual([
      expect.objectContaining({ campaignId: "camp-1", date: "2026-08-01", impressions: 1000, clicks: 25, spend: 5 }),
    ]);
  });

  it("reads a LinkedIn analytics element", () => {
    const rows = parseLinkedinAnalytics({
      elements: [
        {
          impressions: 100,
          clicks: 4,
          costInLocalCurrency: "12.5",
          externalWebsiteConversions: 1,
          dateRange: { start: { year: 2026, month: 8, day: 2 } },
          pivotValues: ["urn:li:sponsoredCampaign:9988"],
        },
      ],
    });
    expect(rows[0]).toMatchObject({ campaignId: "9988", date: "2026-08-02", spend: 12.5, conversions: 1 });
  });

  it("divides Reddit spend micros", () => {
    const rows = parseRedditReport({
      data: { metrics: [{ date: "2026-08-03", campaign_id: "c9", impressions: 10, clicks: 2, spend: 2_500_000 }] },
    });
    expect(rows[0]).toMatchObject({ campaignId: "c9", spend: 2.5, date: "2026-08-03" });
  });

  it("expands an X daily series from the window start", () => {
    const rows = parseXStats(
      {
        data: [
          {
            id: "77",
            id_data: [{ metrics: { impressions: [10, 20], url_clicks: [1, 2], billed_charge_local_micro: [1_000_000, 2_000_000] } }],
          },
        ],
      },
      "2026-08-01",
    );
    expect(rows.map((r) => r.date)).toEqual(["2026-08-01", "2026-08-02"]);
    expect(rows[1].spend).toBe(2);
  });
});
