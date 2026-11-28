import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isAgencyOperator } from "@/lib/auth";
import { getClientUnscoped } from "@/lib/clients";
import { putConnectStash, readConnectStash } from "@/lib/connect-stash";
import { isNetworkPlatform } from "@/lib/platforms";
import { SETUP_SECTION } from "@/lib/setup-sections";
import { exchangeNetworkCode, finishXConnect, listNetworkAccounts } from "@/lib/networks/oauth";
import { readNetworkState } from "@/lib/networks/state";
import { NETWORK_STATE_COOKIE } from "../authorize/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ network: string }> }) {
  if (!isAgencyOperator(await getSessionUser())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { network } = await ctx.params;
  if (!isNetworkPlatform(network)) {
    return NextResponse.json({ error: "Unknown network" }, { status: 404 });
  }
  const url = req.nextUrl;
  const cookie = req.cookies.get(NETWORK_STATE_COOKIE)?.value ?? "";
  // X's OAuth 1.0a callback does not echo `state`. The cookie is the signed state.
  const rawState = network === "x" ? cookie : (url.searchParams.get("state") ?? "");
  const state = readNetworkState(rawState, cookie);
  if (!state || state.network !== network) {
    return NextResponse.redirect(new URL("/oauth/result?provider=ghl&error=1", url));
  }
  const client = await getClientUnscoped(state.clientId, "oauth_state");
  if (!client) return NextResponse.json({ error: "Unknown client" }, { status: 404 });

  try {
    let packed: string;
    let refresh: string | null = null;
    let expiresAt: Date | null = null;
    if (network === "x") {
      const stash = await readConnectStash("x", state.nonce, state.clientId);
      if (!stash.ok) throw new Error("That X sign-in has expired. Start it again.");
      const payload = stash.payload as { oauthToken?: string } | null;
      const verifier = url.searchParams.get("oauth_verifier") ?? "";
      const finished = await finishXConnect(payload?.oauthToken ?? "", stash.token, verifier);
      packed = JSON.stringify({ token: finished.accessToken, secret: finished.accessSecret });
    } else {
      const code = url.searchParams.get("code");
      if (!code) throw new Error("The network did not return an authorization code.");
      const token = await exchangeNetworkCode(network, code);
      packed = token.accessToken;
      refresh = token.refreshToken;
      expiresAt = token.expiresAt;
    }
    const accounts = await listNetworkAccounts(network, packed);
    const stashId = await putConnectStash(network, client.id, packed, {
      tokenExpiresAt: expiresAt,
      payload: { refresh, accounts },
    });
    const back = new URL(`/c/${client.slug}/setup`, url);
    back.searchParams.set("networkStash", stashId);
    back.searchParams.set("network", network);
    back.hash = SETUP_SECTION.networks;
    const res = NextResponse.redirect(back);
    res.cookies.delete(NETWORK_STATE_COOKIE);
    return res;
  } catch (err) {
    console.error(`[network-oauth] ${network} failed:`, err);
    const back = new URL(`/c/${client.slug}/setup`, url);
    back.hash = SETUP_SECTION.networks;
    back.searchParams.set("networkError", "1");
    return NextResponse.redirect(back);
  }
}
