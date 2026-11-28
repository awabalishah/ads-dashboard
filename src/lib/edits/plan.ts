import type { AdPlatform } from "@/lib/platforms";

/**
 * What to change, computed from the numbers and nothing else.
 *
 * The keep/kill engine says whether a campaign is off the rest of the account.
 * This says the edit: pause it, move its budget, or change the creative or the
 * page. A language model does not pick the edit. The operator confirms it
 * before anything is sent to an ad platform.
 */

export interface CampaignSnapshot {
  campaignId: string;
  campaignName: string | null;
  /** The ad account this campaign was pulled from. Empty when the table has none. */
  accountId?: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
}

export type EditKind =
  | "pause"
  | "raise_budget"
  | "cut_budget"
  | "refresh_creative"
  | "fix_landing"
  | "fix_tracking";

/** Writes that hit the ad platform. The others are work a person does in the ads manager or on the site. */
export const PLATFORM_EDITS: ReadonlySet<EditKind> = new Set(["pause", "raise_budget", "cut_budget"]);

export interface EditProposal {
  id: string;
  kind: EditKind;
  campaignId: string;
  campaignName: string | null;
  severity: "act" | "review";
  title: string;
  why: string;
  /** The change, in the operator's words, including the direction of a budget move. */
  change: string;
  /** Suggested daily budget multiplier. The operator types the resulting amount. */
  budgetFactor: number | null;
}

const MIN_SPEND = 50;
const MIN_CLICKS = 30;
const MIN_IMPRESSIONS = 4000;

function money(n: number, currency: string): string {
  try {
    return n.toLocaleString("en-US", { style: "currency", currency, maximumFractionDigits: 0 });
  } catch {
    return `${currency} ${Math.round(n)}`;
  }
}

function nameOf(c: CampaignSnapshot): string {
  return c.campaignName?.trim() || c.campaignId || "This campaign";
}

function proposal(
  platform: AdPlatform,
  kind: EditKind,
  c: Pick<CampaignSnapshot, "campaignId" | "campaignName">,
  rest: Omit<EditProposal, "id" | "kind" | "campaignId" | "campaignName">,
): EditProposal {
  return {
    id: `${platform}:${kind}:${c.campaignId || "account"}`,
    kind,
    campaignId: c.campaignId,
    campaignName: c.campaignName,
    ...rest,
  };
}

/**
 * One edit per campaign, the strongest that the sample supports, plus at most
 * one account-level tracking warning.
 *
 * Thresholds match the reason keep/kill refuses to kill a $30 test: zero
 * results on less than a few expected results' worth of spend is an ordinary
 * outcome, and pausing it spends the client's learning budget on a coin toss.
 */
export function planEdits(
  platform: AdPlatform,
  campaigns: readonly CampaignSnapshot[],
  currency = "USD",
): EditProposal[] {
  const live = campaigns.filter((c) => c.campaignId && (c.spend > 0 || c.impressions > 0));
  const totalSpend = live.reduce((s, c) => s + c.spend, 0);
  const totalClicks = live.reduce((s, c) => s + c.clicks, 0);
  const totalConv = live.reduce((s, c) => s + c.conversions, 0);

  const out: EditProposal[] = [];

  if (totalConv === 0 && totalSpend >= 100 && totalClicks >= 40) {
    out.push(
      proposal(platform, "fix_tracking", { campaignId: "", campaignName: null }, {
        severity: "act",
        title: "Results are not arriving",
        why: `${money(totalSpend, currency)} and ${Math.round(totalClicks)} clicks produced no results. That pattern is a broken pixel, a form that never fires, or a result the platform is not counting — pausing campaigns would hide it.`,
        change: "Check the pixel or conversion event, then confirm a test lead lands before changing budgets.",
        budgetFactor: null,
      }),
    );
  }

  const trackingBroken = totalConv === 0 && totalSpend >= 100 && totalClicks >= 40;

  for (const c of live) {
    const othersSpend = totalSpend - c.spend;
    const othersConv = totalConv - c.conversions;
    const othersImpr = live.reduce((s, x) => s + x.impressions, 0) - c.impressions;
    const othersClicks = totalClicks - c.clicks;
    const benchCpa = othersConv > 0 ? othersSpend / othersConv : null;
    const ownCpa = c.conversions > 0 ? c.spend / c.conversions : null;
    const ctr = c.impressions > 0 ? c.clicks / c.impressions : 0;
    const benchCtr = othersImpr > 0 ? othersClicks / othersImpr : null;
    const cvr = c.clicks > 0 ? c.conversions / c.clicks : 0;
    const benchCvr = othersClicks > 0 ? othersConv / othersClicks : null;
    const label = nameOf(c);

    if (
      !trackingBroken &&
      c.conversions === 0 &&
      c.clicks >= MIN_CLICKS &&
      c.spend >= Math.max(MIN_SPEND, benchCpa != null ? benchCpa * 3 : MIN_SPEND)
    ) {
      out.push(
        proposal(platform, "pause", c, {
          severity: "act",
          title: `Pause ${label}`,
          why: `${money(c.spend, currency)} and ${Math.round(c.clicks)} clicks, and no results. The rest of the account ${benchCpa != null ? `is producing results at about ${money(benchCpa, currency)} each` : "has results this campaign does not"}.`,
          change: "Set the campaign to paused. History already pulled stays on the dashboard.",
          budgetFactor: null,
        }),
      );
      continue;
    }

    if (ownCpa != null && benchCpa != null && c.conversions >= 5 && ownCpa <= benchCpa * 0.7 && c.spend >= MIN_SPEND) {
      out.push(
        proposal(platform, "raise_budget", c, {
          severity: "act",
          title: `Give ${label} more budget`,
          why: `A result here costs ${money(ownCpa, currency)}, against about ${money(benchCpa, currency)} on the rest of the account, on ${Math.round(c.conversions)} results.`,
          change: "Raise the daily budget by about 20%, then watch the next seven days before raising it again.",
          budgetFactor: 1.2,
        }),
      );
      continue;
    }

    if (
      ownCpa != null &&
      benchCpa != null &&
      c.conversions >= 3 &&
      ownCpa >= benchCpa * 1.8 &&
      c.spend >= Math.max(MIN_SPEND, benchCpa * 2)
    ) {
      out.push(
        proposal(platform, "cut_budget", c, {
          severity: "review",
          title: `Cut the budget on ${label}`,
          why: `A result here costs ${money(ownCpa, currency)}, against about ${money(benchCpa, currency)} elsewhere, on ${Math.round(c.conversions)} results. Enough to spend less, not enough to switch it off.`,
          change: "Lower the daily budget by about 30%. Leave it running so the comparison stays honest.",
          budgetFactor: 0.7,
        }),
      );
      continue;
    }

    if (benchCtr != null && c.impressions >= MIN_IMPRESSIONS && ctr < benchCtr * 0.5 && c.spend >= MIN_SPEND) {
      out.push(
        proposal(platform, "refresh_creative", c, {
          severity: "review",
          title: `Replace the creative on ${label}`,
          why: `${Math.round(c.impressions).toLocaleString("en-US")} impressions and a click rate under half the rest of the account. The audience is being shown the ad and not choosing it.`,
          change: "Ship a new image or video. Keep the offer and the audience so the test is the creative.",
          budgetFactor: null,
        }),
      );
      continue;
    }

    if (
      benchCtr != null &&
      benchCvr != null &&
      c.clicks >= 40 &&
      ctr >= benchCtr * 0.8 &&
      cvr < benchCvr * 0.5 &&
      c.spend >= MIN_SPEND
    ) {
      out.push(
        proposal(platform, "fix_landing", c, {
          severity: "review",
          title: `The page behind ${label} is dropping people`,
          why: `People click this ad about as often as the others, then convert at under half the rate. The ad is doing its job and the page is not.`,
          change: "Open the landing page on a phone. Check the form, the load, and that the offer matches the ad.",
          budgetFactor: null,
        }),
      );
    }
  }

  const rank: Record<EditKind, number> = {
    fix_tracking: 0,
    pause: 1,
    cut_budget: 2,
    fix_landing: 3,
    refresh_creative: 4,
    raise_budget: 5,
  };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

/** Two or three sentences for the top of the panel. Empty when there is nothing to do. */
export function editSummary(proposals: readonly EditProposal[]): string | null {
  if (proposals.length === 0) return null;
  const count = (k: EditKind) => proposals.filter((p) => p.kind === k).length;
  const parts: string[] = [];
  if (count("fix_tracking")) parts.push("Tracking looks broken, so budget moves are withheld until a result lands.");
  const pauses = count("pause");
  if (pauses) parts.push(`${pauses} campaign${pauses === 1 ? "" : "s"} ${pauses === 1 ? "has" : "have"} spent enough to pause.`);
  const raises = count("raise_budget");
  if (raises) parts.push(`${raises} ${raises === 1 ? "is" : "are"} cheap enough to give more budget.`);
  const cuts = count("cut_budget");
  if (cuts) parts.push(`${cuts} should spend less without being switched off.`);
  const creative = count("refresh_creative") + count("fix_landing");
  if (creative) parts.push(`${creative} ${creative === 1 ? "needs" : "need"} a creative or a landing page, not a budget change.`);
  return parts.join(" ");
}
