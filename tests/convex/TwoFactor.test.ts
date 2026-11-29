import { beforeEach, describe, expect, mock, test } from "bun:test";
import { codeAt, STEP_MILLISECONDS, toBase32 } from "../../convex/Totp";

mock.module("@convex-dev/auth/server", () => ({
    getAuthUserId: async (context: { auth: { getUserIdentity: () => Promise<{ subject: string } | null> } }) =>
        (await context.auth.getUserIdentity())?.subject ?? null,
}));

const { convexTest } = await import("convex-test");
const { api } = await import("../../convex/_generated/api.js");
const { default: schema } = await import("../../convex/schema");

const modules = {
    "../../convex/_generated/api.js": () => import("../../convex/_generated/api.js"),
    "../../convex/_generated/server.js": () => import("../../convex/_generated/server.js"),
    "../../convex/Accounts.ts": () => import("../../convex/Accounts"),
    "../../convex/Clinician.ts": () => import("../../convex/Clinician"),
    "../../convex/RateLimits.ts": () => import("../../convex/RateLimits"),
    "../../convex/TwoFactor.ts": () => import("../../convex/TwoFactor"),
};

let world: ReturnType<typeof convexTest>;

async function clinician()
{
    const userID = await world.run(async context => await context.db.insert("users", { name: "Clinician", email: "clinician@clinic.example", role: "clinician", passwordChangeRequired: false }));
    return world.withIdentity({ subject: userID });
}

async function currentCode(secret: string): Promise<string>
{
    return await codeAt(secret, Math.floor(Date.now() / STEP_MILLISECONDS));
}

beforeEach(() =>
{
    world = convexTest(schema, modules);
});

describe("time-based codes", () =>
{
    test("match the RFC 6238 SHA-1 test vector", async () =>
    {
        const secret = toBase32(new TextEncoder().encode("12345678901234567890"));

        expect(await codeAt(secret, 1)).toBe("287082");
        expect(await codeAt(secret, 37037036)).toBe("081804");
    });
});

describe("two-factor sign-in", () =>
{
    test("a clinician must enrol before seeing patients, and a code unlocks only their session", async () =>
    {
        const me = await clinician();
        expect(await me.query(api.Clinician.patients, {})).toBeNull();
        expect((await me.query(api.Accounts.me, {}))?.twoFactor).toBe("enroll");

        const started = await me.action(api.TwoFactor.begin, {});
        if (started.status !== "complete")
        {
            throw new Error("Enrolment did not start.");
        }
        expect(started.uri).toContain(`secret=${started.secret}`);

        expect(await me.action(api.TwoFactor.verify, { code: await currentCode(started.secret) })).toEqual({ status: "complete" });
        expect(await me.query(api.Clinician.patients, {})).toEqual([]);
        expect((await me.query(api.Accounts.me, {}))?.twoFactor).toBe("done");
    });

    test("a used code cannot be replayed and wrong codes are limited", async () =>
    {
        const me = await clinician();
        const started = await me.action(api.TwoFactor.begin, {});
        if (started.status !== "complete")
        {
            throw new Error("Enrolment did not start.");
        }
        const code = await currentCode(started.secret);
        await me.action(api.TwoFactor.verify, { code });

        expect(await me.action(api.TwoFactor.verify, { code })).toEqual({ status: "error", error: "INVALID_CODE" });
        for (let attempt = 0; attempt < 3; attempt++)
        {
            await me.action(api.TwoFactor.verify, { code: "000000" });
        }
        expect(await me.action(api.TwoFactor.verify, { code: "000000" })).toEqual({ status: "error", error: "RATE_LIMITED" });
    });

    test("patients are never asked for a code", async () =>
    {
        const userID = await world.run(async context => await context.db.insert("users", { name: "Patient", role: "patient", passwordChangeRequired: false }));

        expect((await world.withIdentity({ subject: userID }).query(api.Accounts.me, {}))?.twoFactor).toBe("done");
        expect(await world.withIdentity({ subject: userID }).action(api.TwoFactor.begin, {})).toEqual({ status: "error", error: "FORBIDDEN" });
    });
});
