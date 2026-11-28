import { describe, expect, it } from "vitest";
import { oauth1BaseString, oauth1Sign } from "./oauth1";

describe("oauth1", () => {
  it("sorts and encodes the base string the way RFC 5849 specifies", () => {
    const base = oauth1BaseString("POST", "https://api.x.com/oauth/request_token", {
      oauth_consumer_key: "key",
      oauth_nonce: "n",
      oauth_callback: "https://dash.example.com/cb",
    });
    expect(base.startsWith("POST&https%3A%2F%2Fapi.x.com%2Foauth%2Frequest_token&")).toBe(true);
    const params = decodeURIComponent(base.split("&").slice(2).join("&"));
    expect(params.indexOf("oauth_callback")).toBeLessThan(params.indexOf("oauth_consumer_key"));
  });

  it("signs with the consumer secret and the token secret", () => {
    const base = "POST&https%3A%2F%2Fexample.com%2F&";
    expect(oauth1Sign(base, "secret", "token")).toBe(oauth1Sign(base, "secret", "token"));
    expect(oauth1Sign(base, "secret", "token")).not.toBe(oauth1Sign(base, "secret", "other"));
  });
});
