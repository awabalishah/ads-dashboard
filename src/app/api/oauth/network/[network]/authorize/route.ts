import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAgencyOperator } from "@/lib/auth";
import { putConnectStash } from "@/lib/connect-stash";
import { isNetworkPlatform } from "@/lib/platforms";
import { isNetworkConnectConfigured, buildNetworkAuthorizeUrl, networkRedirectUri, startXConnect } from "@/lib/networks/oauth";
import { signNetworkState } from "@/lib/networks/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const NETWORK_STATE_COOKIE = "network_oauth_state";

export async function GET(req: NextRequest, ctx: { params: Promise<{ network: string }> }) {
  if (!isAgencyOperator(await getSessionUser())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { network } = await ctx.params;
  if (!isNetworkPlatform(network)) {
    return NextResponse.json({ error: "Unknown network" }, { status: 404 });
  }
  if (!isNetworkConnectConfigured(network)) {
    return NextResponse.json({ error: `${network} is not configured on this installation.` }, { status: 500 });
  }
  const clientId = req.nextUrl.searchParams.get("clientId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) {
    return NextResponse.json({ error: "clientId is required" }, { status: 400 });
  }

  let nonce = randomBytes(16).toString("hex");
  let location: string;
  if (network === "x") {
    const started = await startXConnect(networkRedirectUri("x"));
    nonce = await putConnectStash("x", clientId, started.oauthTokenSecret, {
      payload: { phase: "request", oauthToken: started.oauthToken },
    });
    location = started.url;
  } else {
    location = buildNetworkAuthorizeUrl(network, signNetworkState(network, clientId, nonce));
  }

  const state = signNetworkState(network, clientId, nonce);
  if (network !== "x") {
    const u = new URL(location);
    u.searchParams.set("state", state);
    location = u.toString();
  }
  const res = NextResponse.redirect(location);
  res.cookies.set(NETWORK_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 900,
  });
  return res;
}
