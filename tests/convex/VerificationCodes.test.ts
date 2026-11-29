import { beforeEach, describe, expect, test } from "bun:test";
import { claimSignUp, hashCode, MAXIMUM_ATTEMPTS } from "../../convex/VerificationCodes";

const { convexTest } = await import("convex-test");
const { api, internal } = await import("../../convex/_generated/api.js");
const { default: schema } = await import("../../convex/schema");

const modules = {
    "../../convex/_generated/api.js": () => import("../../convex/_generated/api.js"),
    "../../convex/_generated/server.js": () => import("../../convex/_generated/server.js"),
    "../../convex/VerificationCodes.ts": () => import("../../convex/VerificationCodes"),
    "../../convex/RateLimits.ts": () => import("../../convex/RateLimits"),
};

const EMAIL = "avery@home.example";

let world: ReturnType<typeof convexTest>;

async function issue(purpose: "signUp" | "reset", code: string): Promise<void>
{
    await world.mutation(internal.VerificationCodes.store, { email: EMAIL, purpose, hash: await hashCode(EMAIL, purpose, code) });
}

async function codes()
{
    return await world.run(async context => await context.db.query("verificationCodes").collect());
}

beforeEach(() =>
{
    world = convexTest(schema, modules);
});

describe("sign-up codes", () =>
{
    test("the right code verifies the email once, and the account can claim it only once", async () =>
    {
        await issue("signUp", "482915");

        expect(await world.action(api.VerificationCodes.verifySignUp, { email: "Avery@Home.example", code: " 482915 " })).toEqual({ status: "complete" });
        expect(await world.run(async context => await claimSignUp(context, EMAIL))).toBe(true);
        expect(await world.run(async context => await claimSignUp(context, EMAIL))).toBe(false);
    });

    test("an account cannot be claimed before the code is entered", async () =>
    {
        await issue("signUp", "482915");

        expect(await world.run(async context => await claimSignUp(context, EMAIL))).toBe(false);
    });

    test("wrong guesses lock the code, even for the right code afterwards", async () =>
    {
        await issue("signUp", "482915");

        for (let attempt = 0; attempt < MAXIMUM_ATTEMPTS; attempt++)
        {
            expect(await world.action(api.VerificationCodes.verifySignUp, { email: EMAIL, code: "000000" })).toEqual({ status: "error", error: "INVALID_EMAIL_CODE" });
        }
        expect(await world.action(api.VerificationCodes.verifySignUp, { email: EMAIL, code: "482915" })).toEqual({ status: "error", error: "INVALID_EMAIL_CODE" });
    });

    test("an existing account cannot start a second sign-up", async () =>
    {
        await world.run(async context => await context.db.insert("users", { name: "Avery", email: EMAIL, role: "patient", passwordChangeRequired: false }));

        expect(await world.action(api.VerificationCodes.startSignUp, { name: "Avery", email: EMAIL })).toEqual({ status: "error", error: "EMAIL_TAKEN" });
        expect(await codes()).toHaveLength(0);
    });
});

describe("password reset requests", () =>
{
    test("answer the same whether or not the account exists, and only email real accounts", async () =>
    {
        expect(await world.action(api.VerificationCodes.requestReset, { email: EMAIL })).toEqual({ status: "complete" });
        expect(await codes()).toHaveLength(0);

        await world.run(async context => await context.db.insert("users", { name: "Avery", email: EMAIL, role: "patient", passwordChangeRequired: false }));

        expect(await world.action(api.VerificationCodes.requestReset, { email: EMAIL })).toEqual({ status: "complete" });
        expect((await codes()).map(code => code.purpose)).toEqual(["reset"]);
    });

    test("a wrong reset code changes nothing", async () =>
    {
        await issue("reset", "482915");

        const result = await world.mutation(internal.VerificationCodes.applyReset, { email: EMAIL, hash: await hashCode(EMAIL, "reset", "111111"), password: "copper kettle", minimumLength: 8 });

        expect(result).toEqual({ status: "error", error: "INVALID_EMAIL_CODE" });
        expect((await codes())[0]?.attempts).toBe(1);
    });
});
