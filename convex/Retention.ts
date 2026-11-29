import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { POLICIES } from "./RateLimits";

const DAY = 86_400_000;
const VERIFIED_SESSION_DAYS = 30;
const EXPIRED_CODE_DAYS = 30;

export const purge = internalMutation({
    args: {},
    returns: v.object({ rateLimits: v.number(), verifiedSessions: v.number(), linkCodes: v.number(), verifyCodes: v.number() }),
    handler: async (ctx) =>
    {
        const now = Date.now();
        const longestWindow = Math.max(...Object.values(POLICIES).map(policy => policy.window));
        const limits = (await ctx.db.query("rateLimits").collect()).filter(limit => now - limit.windowStart >= longestWindow);
        const sessions = (await ctx.db.query("verifiedSessions").collect()).filter(session => now - session.verifiedAt >= VERIFIED_SESSION_DAYS * DAY);
        const codes = (await ctx.db.query("linkCodes").collect()).filter(code => code.status !== "used" && now - code.expiresAt >= EXPIRED_CODE_DAYS * DAY);
        const verifyCodes = (await ctx.db.query("verifyCodes").collect()).filter(code => now - code.expiresAt >= DAY);
        await Promise.all([...limits, ...sessions, ...codes, ...verifyCodes].map(document => ctx.db.delete(document._id)));
        return { rateLimits: limits.length, verifiedSessions: sessions.length, linkCodes: codes.length, verifyCodes: verifyCodes.length };
    },
});
