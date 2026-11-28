import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { clients, networkAdAccounts } from "@/db/schema";
import { safeEqual } from "@/lib/crypto";
import { syncClientNetworks } from "@/lib/networks/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Nightly pull for LinkedIn, Snapchat, Pinterest, X and Reddit.
 * A client with none of those accounts is skipped. Safe to call often: each
 * run upserts the trailing 7 days.
 */
export async function GET(req: NextRequest) {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(bearer, secret)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const connected = await db
    .selectDistinct({ clientId: networkAdAccounts.clientId })
    .from(networkAdAccounts)
    .where(eq(networkAdAccounts.status, "active"));
  const results: Array<{ slug: string; status: string }> = [];
  for (const row of connected) {
    const [client] = await db.select().from(clients).where(eq(clients.id, row.clientId)).limit(1);
    if (!client || client.status === "archived") {
      results.push({ slug: row.clientId, status: "skipped" });
      continue;
    }
    const out = await syncClientNetworks(client, 7, false);
    results.push({ slug: client.slug, status: out.errors.length ? "failed" : "ok" });
  }
  return NextResponse.json({ ok: true, results, deferred: 0 });
}
