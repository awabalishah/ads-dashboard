"use client";

import { useEffect, useState } from "react";
import type { AdPlatform } from "@/lib/platforms";
import { PLATFORM_EDITS, type EditProposal } from "@/lib/edits/plan";

/**
 * The edits the numbers support, and the button that sends one of them.
 * Nothing is sent until the operator confirms that exact change.
 */
export function EditPlan({
  slug,
  platform,
  currency,
}: {
  slug: string;
  platform: AdPlatform;
  currency: string;
}) {
  const [summary, setSummary] = useState<string | null>(null);
  const [rows, setRows] = useState<EditProposal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError(null);
    fetch(`/api/c/${slug}/edits?platform=${platform}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Could not load recommendations.");
        return body as { proposals: EditProposal[]; summary: string | null };
      })
      .then((body) => {
        if (cancelled) return;
        setRows(body.proposals);
        setSummary(body.summary);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load recommendations.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug, platform]);

  async function apply(row: EditProposal) {
    const writes = PLATFORM_EDITS.has(row.kind);
    const amount = row.budgetFactor != null ? Number(budgets[row.id]) : undefined;
    if (writes && row.kind !== "pause" && (!amount || amount <= 0)) {
      setDone((d) => ({ ...d, [row.id]: "Enter the new daily budget first." }));
      return;
    }
    const verb = row.kind === "pause" ? `Pause this campaign on ${platform}?` : `Apply this change on ${platform}?`;
    if (writes && !window.confirm(`${verb}\n\n${row.change}`)) return;
    setBusy(row.id);
    try {
      const res = await fetch(`/api/c/${slug}/edits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          proposalId: row.id,
          confirm: true,
          dailyBudget: amount,
        }),
      });
      const body = await res.json().catch(() => ({}));
      setDone((d) => ({
        ...d,
        [row.id]: res.ok ? (writes ? "Sent." : "Noted.") : body.error || "Not applied.",
      }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card" style={{ padding: 20 }}>
      <h2 className="section-title">Edits to make</h2>
      <p className="mt-1 text-[13px]" style={{ color: "var(--text-muted)" }}>
        From the last 30 days on {platform}, in {currency}. A pause or a budget change is sent only after you confirm it. Creative and landing-page notes stay here until you mark them done.
      </p>
      {summary && (
        <p className="mt-3 text-[14px]" style={{ color: "var(--text-primary)" }}>
          {summary}
        </p>
      )}
      {error && (
        <p className="mt-3 text-[13px]" style={{ color: "var(--status-critical)" }}>
          {error}
        </p>
      )}
      {rows === null && !error && (
        <p className="mt-3 text-[13px]" style={{ color: "var(--text-muted)" }}>
          Reading the campaigns…
        </p>
      )}
      {rows?.length === 0 && (
        <p className="mt-3 text-[13px]" style={{ color: "var(--text-muted)" }}>
          Nothing in this window is far enough from the rest of the account to change.
        </p>
      )}
      <ul className="mt-3 flex flex-col">
        {rows?.map((row) => (
          <li key={row.id} className="border-t py-3" style={{ borderColor: "var(--border)" }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-medium" style={{ color: "var(--text-primary)" }}>
                  {row.title}
                </div>
                <p className="mt-1 text-[13px]" style={{ color: "var(--text-secondary)" }}>
                  {row.why}
                </p>
                <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                  {row.change}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {row.budgetFactor != null && (
                  <input
                    inputMode="decimal"
                    placeholder="New daily budget"
                    value={budgets[row.id] ?? ""}
                    onChange={(e) => setBudgets((b) => ({ ...b, [row.id]: e.target.value }))}
                    className="w-36 rounded-[var(--radius-sm)] border px-2 py-1.5 text-[13px]"
                    style={{ borderColor: "var(--border-strong)", background: "var(--surface-1)" }}
                  />
                )}
                <button
                  type="button"
                  disabled={busy === row.id || Boolean(done[row.id])}
                  onClick={() => apply(row)}
                  className="rounded-[var(--radius-sm)] px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
                  style={{ background: "var(--accent)" }}
                >
                  {done[row.id] ?? (PLATFORM_EDITS.has(row.kind) ? "Apply" : "Mark done")}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
