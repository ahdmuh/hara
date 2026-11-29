import { describe, expect, test } from "bun:test";

const { convexTest } = await import("convex-test");
const { internal } = await import("../../convex/_generated/api.js");
const { default: schema } = await import("../../convex/schema");

const modules = {
    "../../convex/_generated/api.js": () => import("../../convex/_generated/api.js"),
    "../../convex/_generated/server.js": () => import("../../convex/_generated/server.js"),
    "../../convex/Retention.ts": () => import("../../convex/Retention"),
};

const DAY = 86_400_000;

describe("retention", () =>
{
    test("the daily purge removes only records that are no longer needed", async () =>
    {
        const world = convexTest(schema, modules);
        const now = Date.now();
        await world.run(async (context) =>
        {
            const clinicianID = await context.db.insert("users", { name: "Clinician", email: "c@clinic.example", role: "clinician", passwordChangeRequired: false });
            await context.db.insert("rateLimits", { key: "registerOverall:all", windowStart: now - 2 * DAY, count: 3 });
            await context.db.insert("rateLimits", { key: "linkPerPatient:recent", windowStart: now - 60_000, count: 1 });
            await context.db.insert("verifiedSessions", { sessionID: "old", userID: clinicianID, verifiedAt: now - 31 * DAY });
            await context.db.insert("verifiedSessions", { sessionID: "new", userID: clinicianID, verifiedAt: now - DAY });
            await context.db.insert("linkCodes", { clinicianID, code: "OLDCODE1", expiresAt: now - 31 * DAY, status: "pending" });
            await context.db.insert("linkCodes", { clinicianID, code: "FRESHCD1", expiresAt: now + 20 * DAY, status: "pending" });
            await context.db.insert("verificationCodes", { email: "old@home.example", purpose: "reset", hash: "x", expiresAt: now - 2 * DAY, attempts: 0 });
            await context.db.insert("verificationCodes", { email: "new@home.example", purpose: "reset", hash: "y", expiresAt: now + 60_000, attempts: 0 });
        });

        const purged = await world.mutation(internal.Retention.purge, {});

        expect(purged).toEqual({ rateLimits: 1, verifiedSessions: 1, linkCodes: 1, verificationCodes: 1 });

        const left = await world.run(async context => ({
            limits: (await context.db.query("rateLimits").collect()).map(limit => limit.key),
            sessions: (await context.db.query("verifiedSessions").collect()).map(session => session.sessionID),
            codes: (await context.db.query("linkCodes").collect()).map(code => code.code),
        }));
        expect(left).toEqual({ limits: ["linkPerPatient:recent"], sessions: ["new"], codes: ["FRESHCD1"] });
    });
});
