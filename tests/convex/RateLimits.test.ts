import { afterEach, describe, expect, test } from "bun:test";
import { allowlisted, networkOf } from "../../convex/RateLimits";

afterEach(() =>
{
    delete process.env.RATE_LIMIT_ALLOWLIST;
});

describe("rate limit subjects", () =>
{
    test("IPv4 addresses are limited one by one", () =>
    {
        expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    });

    test("IPv6 addresses in the same /64 network share a limit", () =>
    {
        expect(networkOf("2001:db8:85a3:0:1::7")).toBe("2001:db8:85a3:0::/64");
        expect(networkOf("2001:0db8:85a3:0000:ffff:ffff:ffff:ffff")).toBe("2001:db8:85a3:0::/64");
        expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    });

    test("allowlisted addresses and networks skip the per-address limit", () =>
    {
        process.env.RATE_LIMIT_ALLOWLIST = "198.51.100.4, 2001:db8:85a3:0::/64";

        expect(allowlisted("198.51.100.4")).toBe(true);
        expect(allowlisted("2001:db8:85a3::42")).toBe(true);
        expect(allowlisted("198.51.100.5")).toBe(false);
    });
});
