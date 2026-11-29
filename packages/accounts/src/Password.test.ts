import { afterEach, describe, expect, mock, test } from "bun:test";
import { failedRules, timesLeaked } from "./Password";

const EMAIL = "jordan.lee@clinic.ca";

const ORIGINAL = globalThis.fetch;

function respond(handler: () => Promise<Response>)
{
    const fake = mock(handler);
    globalThis.fetch = fake as unknown as typeof fetch;
    return fake;
}

afterEach(() =>
{
    globalThis.fetch = ORIGINAL;
});

describe("failedRules", () =>
{
    test("accepts a long passphrase without forcing symbols or capitals", () =>
    {
        expect(failedRules("copper kettle on the hill", EMAIL)).toEqual([]);
    });

    test.each([
        ["too short", "short one", "length"],
        ["the email name", "jordan.lee forever and ever", "personal"],
    ])("rejects %s", (_, password, rule) =>
    {
        expect(failedRules(password, EMAIL).map(entry => entry.id)).toEqual([rule]);
    });
});

describe("timesLeaked", () =>
{
    test("sends only the hash prefix and reads the matching count", async () =>
    {
        const fetch = respond(async () => new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:3861493\r\n0000000000000000000000000000000000A:0"));

        expect(await timesLeaked("password")).toBe(3861493);
        expect(String((fetch.mock.calls[0] as unknown[] | undefined)?.[0])).toBe("https://api.pwnedpasswords.com/range/5BAA6");
    });

    test("reports an unknown password as never leaked and a failed lookup as unknown", async () =>
    {
        respond(async () => new Response("0000000000000000000000000000000000A:0"));
        expect(await timesLeaked("copper kettle on the hill")).toBe(0);

        respond(async () =>
        {
            throw new Error("offline");
        });
        expect(await timesLeaked("copper kettle on the hill")).toBeNull();
    });
});
