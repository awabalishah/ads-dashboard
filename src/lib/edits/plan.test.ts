import { describe, expect, it } from "vitest";
import { editSummary, planEdits, type CampaignSnapshot } from "./plan";

const c = (over: Partial<CampaignSnapshot> & Pick<CampaignSnapshot, "campaignId">): CampaignSnapshot => ({
  campaignName: over.campaignId,
  spend: 0,
  impressions: 0,
  clicks: 0,
  conversions: 0,
  ...over,
});

describe("planEdits", () => {
  it("does not pause a small test that has not spent a few results' worth", () => {
    const out = planEdits("meta", [
      c({ campaignId: "a", spend: 40, clicks: 8, conversions: 0, impressions: 500 }),
      c({ campaignId: "b", spend: 200, clicks: 40, conversions: 8, impressions: 2000 }),
    ]);
    expect(out.find((p) => p.campaignId === "a")).toBeUndefined();
  });

  it("pauses a campaign that spent several results' worth and returned nothing", () => {
    const out = planEdits("linkedin", [
      c({ campaignId: "dead", campaignName: "Winter", spend: 400, clicks: 80, conversions: 0, impressions: 8000 }),
      c({ campaignId: "live", spend: 200, clicks: 40, conversions: 10, impressions: 2000 }),
    ]);
    const pause = out.find((p) => p.kind === "pause");
    expect(pause?.campaignId).toBe("dead");
    expect(pause?.id).toBe("linkedin:pause:dead");
  });

  it("withholds pauses when the whole account has clicks and no results", () => {
    const out = planEdits("snapchat", [
      c({ campaignId: "a", spend: 200, clicks: 50, conversions: 0, impressions: 4000 }),
      c({ campaignId: "b", spend: 150, clicks: 40, conversions: 0, impressions: 3000 }),
    ]);
    expect(out.map((p) => p.kind)).toEqual(["fix_tracking"]);
    expect(editSummary(out)).toMatch(/Tracking looks broken/);
  });

  it("raises budget only when the campaign is clearly cheaper than the rest", () => {
    const out = planEdits(
      "reddit",
      [
        c({ campaignId: "cheap", spend: 100, clicks: 40, conversions: 10, impressions: 2000 }),
        c({ campaignId: "rest", spend: 500, clicks: 80, conversions: 10, impressions: 8000 }),
      ],
      "GBP",
    );
    const raise = out.find((p) => p.kind === "raise_budget");
    expect(raise?.campaignId).toBe("cheap");
    expect(raise?.budgetFactor).toBe(1.2);
    expect(raise?.why).toMatch(/£/);
  });

  it("asks for a new creative when the click rate has collapsed", () => {
    const out = planEdits("x", [
      c({ campaignId: "tired", spend: 80, impressions: 10000, clicks: 20, conversions: 2 }),
      c({ campaignId: "fresh", spend: 80, impressions: 2000, clicks: 80, conversions: 4 }),
    ]);
    expect(out.some((p) => p.kind === "refresh_creative" && p.campaignId === "tired")).toBe(true);
  });
});
