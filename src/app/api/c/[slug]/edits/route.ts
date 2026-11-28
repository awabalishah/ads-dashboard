import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clientAccessGuard, getSessionUser, isAgencyOperator } from "@/lib/auth";
import { getClientForSession } from "@/lib/clients";
import { trailingWindow } from "@/lib/dates";
import { applyEdit, editsFor } from "@/lib/edits/apply";
import { isAdPlatform } from "@/lib/platforms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  platform: z.string(),
  proposalId: z.string().min(1).max(200),
  confirm: z.literal(true),
  dailyBudget: z.number().positive().max(1_000_000).optional(),
});

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const denied = await clientAccessGuard(slug);
  if (denied) return denied;
  if (!isAgencyOperator(await getSessionUser())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const client = await getClientForSession(await getSessionUser(), slug);
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const platform = req.nextUrl.searchParams.get("platform");
  if (!isAdPlatform(platform)) {
    return NextResponse.json({ error: "Unknown platform" }, { status: 400 });
  }
  const window = trailingWindow(30, client.timezone || "UTC");
  const plan = await editsFor(client, platform, window.startKey, window.endKey);
  return NextResponse.json(plan);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const denied = await clientAccessGuard(slug);
  if (denied) return denied;
  if (!isAgencyOperator(await getSessionUser())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const client = await getClientForSession(await getSessionUser(), slug);
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isAdPlatform(parsed.data.platform)) {
    return NextResponse.json({ error: "Confirm the edit and name the platform." }, { status: 400 });
  }
  const window = trailingWindow(30, client.timezone || "UTC");
  const result = await applyEdit({
    client,
    platform: parsed.data.platform,
    proposalId: parsed.data.proposalId,
    startKey: window.startKey,
    endKey: window.endKey,
    dailyBudget: parsed.data.dailyBudget,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  return NextResponse.json({ ok: true });
}
