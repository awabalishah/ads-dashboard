import { createHmac, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.AUTH_SECRET || process.env.ENCRYPTION_KEY;
  if (!s) throw new Error("Set AUTH_SECRET or ENCRYPTION_KEY before connecting a network.");
  return s;
}

/** `network.clientId.nonce.sig` — the nonce is a random string or an X request-token stash id. */
export function signNetworkState(network: string, clientId: string, nonce: string): string {
  const payload = `${network}.${clientId}.${nonce}`;
  const sig = createHmac("sha256", secret()).update(payload).digest("hex").slice(0, 32);
  return `${payload}.${sig}`;
}

export function readNetworkState(
  state: string,
  cookie: string,
): { network: string; clientId: string; nonce: string } | null {
  if (!state || state !== cookie) return null;
  const parts = state.split(".");
  if (parts.length !== 4) return null;
  const [network, clientId, nonce, sig] = parts;
  const expected = createHmac("sha256", secret()).update(`${network}.${clientId}.${nonce}`).digest("hex").slice(0, 32);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  return { network, clientId, nonce };
}
