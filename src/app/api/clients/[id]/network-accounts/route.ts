import { after } from "next/server";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { networkAdAccounts } from "@/db/schema";
import { requireClient } from "@/lib/auth";
import { dropConnectStash, readConnectStash } from "@/lib/connect-stash";
import { encrypt } from "@/lib/crypto";
import { isNetworkPlatform, NETWORK_PLATFORMS } from "@/lib/platforms";
import { backfillClientNetworks } from "@/lib/networks/sync";
import type { NetworkAccount } from "@/lib/networks/rows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  stash: z.string().min(8).max(64),
  network: z.string(),
  accountIds: z.array(z.string().min(1)).min(1).max(50),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const got = await requireClient(id);
  if ("denied" in got) return got.denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isNetworkPlatform(parsed.data.network)) {
    return NextResponse.json({ error: "Choose at least one account." }, { status: 400 });
  }
  const { network, stash, accountIds } = parsed.data;
  const stored = await readConnectStash(network, stash, got.client.id);
  if (!stored.ok) {
    return NextResponse.json({ error: "That sign-in has expired. Connect again." }, { status: 410 });
  }
  const payload = stored.payload as { refresh?: string | null; accounts?: NetworkAccount[] } | null;
  const known = new Map((payload?.accounts ?? []).map((a) => [a.id, a]));
  const chosen = accountIds.filter((accountId) => known.has(accountId));
  if (chosen.length === 0) {
    return NextResponse.json({ error: "None of those accounts were on this sign-in." }, { status: 400 });
  }
  for (const accountId of chosen) {
    const account = known.get(accountId)!;
    await db
      .insert(networkAdAccounts)
      .values({
        clientId: got.client.id,
        network,
        accountId,
        accountName: account.name,
        currency: account.currency,
        timezone: account.timezone,
        accessTokenEncrypted: encrypt(stored.token),
        refreshTokenEncrypted: payload?.refresh ? encrypt(payload.refresh) : null,
        tokenExpiresAt: stored.tokenExpiresAt,
        status: "active",
      })
      .onConflictDoUpdate({
        target: [networkAdAccounts.clientId, networkAdAccounts.network, networkAdAccounts.accountId],
        set: {
          accountName: account.name,
          currency: account.currency,
          timezone: account.timezone,
          accessTokenEncrypted: encrypt(stored.token),
          refreshTokenEncrypted: payload?.refresh ? encrypt(payload.refresh) : null,
          tokenExpiresAt: stored.tokenExpiresAt,
          status: "active",
          updatedAt: new Date(),
        },
      });
  }
  await dropConnectStash(network, stash);
  after(async () => {
    await backfillClientNetworks(got.client, 90).catch((err: unknown) => {
      console.error("[networks] first import failed:", err);
    });
  });
  return NextResponse.json({ attached: chosen.length });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const got = await requireClient(id);
  if ("denied" in got) return got.denied;
  const accountId = req.nextUrl.searchParams.get("accountId");
  const network = req.nextUrl.searchParams.get("network");
  if (!accountId || !network || !(NETWORK_PLATFORMS as readonly string[]).includes(network)) {
    return NextResponse.json({ error: "Name the account." }, { status: 400 });
  }
  await db
    .update(networkAdAccounts)
    .set({ status: "removed", updatedAt: new Date() })
    .where(
      and(
        eq(networkAdAccounts.clientId, got.client.id),
        eq(networkAdAccounts.network, network),
        eq(networkAdAccounts.accountId, accountId),
      ),
    );
  return NextResponse.json({ ok: true });
}
