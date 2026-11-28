"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NETWORKS } from "@/lib/networks/catalog";
import { NETWORK_PLATFORMS, PLATFORM_LABEL, type NetworkPlatform } from "@/lib/platforms";

export interface NetworkAccountRow {
  id: string;
  network: string;
  accountId: string;
  accountName: string | null;
  currency: string | null;
  status: string;
}

/**
 * Connect LinkedIn, Snapchat, Pinterest, X and Reddit from one section.
 * Each button is absent until that network's app credentials are set.
 */
export function NetworksConnect({
  clientId,
  slug,
  accounts,
  configured,
  stash,
  stashNetwork,
  error,
}: {
  clientId: string;
  slug: string;
  accounts: NetworkAccountRow[];
  configured: NetworkPlatform[];
  stash: { id: string; network: NetworkPlatform; accounts: { id: string; name: string | null }[] } | null;
  stashNetwork: NetworkPlatform | null;
  error: boolean;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const live = accounts.filter((a) => a.status !== "removed");

  async function attach() {
    if (!stash) return;
    const accountIds = Object.entries(picked).filter(([, on]) => on).map(([id]) => id);
    if (accountIds.length === 0) {
      setMessage("Choose at least one account.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/network-accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stash: stash.id, network: stash.network, accountIds }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(body.error || "Could not attach those accounts.");
        return;
      }
      setMessage(null);
      router.replace(`/c/${slug}/setup#networks`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: NetworkAccountRow) {
    if (!confirm(`Remove this ${PLATFORM_LABEL[row.network as NetworkPlatform] ?? row.network} account? Figures already pulled are kept.`)) {
      return;
    }
    setBusy(true);
    try {
      const q = new URLSearchParams({ network: row.network, accountId: row.accountId });
      const res = await fetch(`/api/clients/${clientId}/network-accounts?${q}`, { method: "DELETE" });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="networks" className="card" style={{ padding: 20 }}>
      <h2 className="text-[15px] font-semibold" style={{ color: "var(--text-primary)" }}>
        More networks
      </h2>
      <p className="mt-1 text-[13px]" style={{ color: "var(--text-muted)" }}>
        LinkedIn, Snapchat, Pinterest, X and Reddit. Each one needs its own app in that network’s developer portal. Spend lands on its own tab, and it is never mixed into Meta, Google or TikTok.
      </p>
      {error && (
        <p className="mt-3 text-[13px]" style={{ color: "var(--status-critical)" }}>
          That sign-in did not finish. Start it again from the button below.
        </p>
      )}
      {live.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {live.map((a) => (
            <li
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 py-2"
              style={{ borderColor: "var(--border)" }}
            >
              <span className="text-[13px]" style={{ color: "var(--text-primary)" }}>
                {PLATFORM_LABEL[a.network as NetworkPlatform] ?? a.network}
                {" · "}
                {a.accountName ?? a.accountId}
                {a.currency ? ` · ${a.currency}` : ""}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(a)}
                className="text-[12px] hover:underline"
                style={{ color: "var(--status-critical)" }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {stash && stashNetwork && (
        <div className="mt-4">
          <p className="text-[13px]" style={{ color: "var(--text-primary)" }}>
            Choose which {NETWORKS[stash.network].label} accounts belong to this client.
          </p>
          <ul className="mt-2 flex flex-col gap-1">
            {stash.accounts.map((a) => (
              <li key={a.id}>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={Boolean(picked[a.id])}
                    onChange={(e) => setPicked((p) => ({ ...p, [a.id]: e.target.checked }))}
                  />
                  {a.name ?? a.id}
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={attach}
            className="mt-3 rounded-[var(--radius-sm)] px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-50"
            style={{ background: "var(--accent)" }}
          >
            Attach selected
          </button>
          {message && (
            <p className="mt-2 text-[12.5px]" style={{ color: "var(--status-critical)" }}>
              {message}
            </p>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {NETWORK_PLATFORMS.filter((n) => configured.includes(n)).map((n) => (
          <a
            key={n}
            href={`/api/oauth/network/${n}/authorize?clientId=${encodeURIComponent(clientId)}`}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-[13px] font-medium"
            style={{ borderColor: "var(--border-strong)", color: "var(--text-primary)" }}
          >
            Continue with {PLATFORM_LABEL[n]}
          </a>
        ))}
      </div>
      {configured.length === 0 && (
        <p className="mt-3 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
          None of these apps are configured yet. Add the client id and secret for each network you want — the buttons appear when the pair is set.
        </p>
      )}
    </section>
  );
}
