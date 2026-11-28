import { createHmac, randomBytes } from "node:crypto";

/**
 * OAuth 1.0a, which is the only authentication the X Ads API accepts.
 * A bearer token from X's newer API is rejected on ads-api.x.com.
 */

function enc(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function oauth1BaseString(
  method: string,
  url: string,
  params: Record<string, string>,
): string {
  const u = new URL(url);
  const base = `${u.origin}${u.pathname}`;
  const all: Record<string, string> = { ...params };
  u.searchParams.forEach((value, key) => {
    all[key] = value;
  });
  const pairs = Object.keys(all)
    .sort()
    .map((k) => `${enc(k)}=${enc(all[k])}`);
  return `${method.toUpperCase()}&${enc(base)}&${enc(pairs.join("&"))}`;
}

export function oauth1Sign(base: string, consumerSecret: string, tokenSecret = ""): string {
  const key = `${enc(consumerSecret)}&${enc(tokenSecret)}`;
  return createHmac("sha1", key).update(base).digest("base64");
}

export function oauth1Authorization(input: {
  method: string;
  url: string;
  consumerKey: string;
  consumerSecret: string;
  token?: string;
  tokenSecret?: string;
  /** Extra protocol params, such as oauth_callback or oauth_verifier. */
  protocol?: Record<string, string>;
  /** Form fields that must be part of the signature. */
  body?: Record<string, string>;
}): { authorization: string; base: string } {
  const oauth: Record<string, string> = {
    oauth_consumer_key: input.consumerKey,
    oauth_nonce: randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: "1.0",
    ...(input.token ? { oauth_token: input.token } : {}),
    ...input.protocol,
  };
  const signed = { ...oauth, ...input.body };
  const base = oauth1BaseString(input.method, input.url, signed);
  const signature = oauth1Sign(base, input.consumerSecret, input.tokenSecret);
  oauth.oauth_signature = signature;
  const header =
    "OAuth " +
    Object.keys(oauth)
      .sort()
      .map((k) => `${enc(k)}="${enc(oauth[k])}"`)
      .join(", ");
  return { authorization: header, base };
}
