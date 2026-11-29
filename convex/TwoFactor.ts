import { normalizeEmail } from "@hara/accounts";
import { SITE_URL } from "@hara/email";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { currentUser } from "./Access";
import { matchingStep, toBase32 } from "./Totp";

const ISSUER = "HARA";
const ICON = `${SITE_URL}/icons/hara-180.png`;
const CODE = /^\d{6}$/;

interface ICaller
{
    userID: Id<"users">;
    email: string;
    sessionID: string;
    secret: string | null;
    enabled: boolean;
    lastStep: number;
}

type Result<TError extends string> = { status: "complete" } | { status: "error"; error: TError };

export async function clearTwoFactor(ctx: MutationCtx, userID: Id<"users">): Promise<void>
{
    const records = await Promise.all([
        ctx.db.query("twoFactor").withIndex("by_userID", query => query.eq("userID", userID)).collect(),
        ctx.db.query("verifiedSessions").withIndex("by_userID", query => query.eq("userID", userID)).collect(),
    ]);
    await Promise.all(records.flat().map(record => ctx.db.delete(record._id)));
}

export const caller = internalQuery({
    args: {},
    handler: async (ctx): Promise<ICaller | null> =>
    {
        const user = await currentUser(ctx);
        const identity = await ctx.auth.getUserIdentity();
        if (!user || !identity || user.role === "patient" || user.passwordChangeRequired)
        {
            return null;
        }
        const record = await ctx.db.query("twoFactor").withIndex("by_userID", query => query.eq("userID", user._id)).unique();
        return {
            userID: user._id,
            email: user.email ?? "",
            sessionID: identity.subject,
            secret: record?.secret ?? null,
            enabled: record?.enabledAt !== undefined,
            lastStep: record?.lastStep ?? -1,
        };
    },
});

export const store = internalMutation({
    args: { userID: v.id("users"), secret: v.string() },
    returns: v.null(),
    handler: async (ctx, { userID, secret }) =>
    {
        const existing = await ctx.db.query("twoFactor").withIndex("by_userID", query => query.eq("userID", userID)).unique();
        if (!existing)
        {
            await ctx.db.insert("twoFactor", { userID, secret });
        }
        return null;
    },
});

export const confirm = internalMutation({
    args: { userID: v.id("users"), sessionID: v.string(), step: v.number() },
    returns: v.boolean(),
    handler: async (ctx, { userID, sessionID, step }) =>
    {
        const record = await ctx.db.query("twoFactor").withIndex("by_userID", query => query.eq("userID", userID)).unique();
        if (!record || step <= (record.lastStep ?? -1))
        {
            return false;
        }
        const now = Date.now();
        await ctx.db.patch(record._id, { enabledAt: record.enabledAt ?? now, lastStep: step });
        await ctx.db.insert("verifiedSessions", { sessionID, userID, verifiedAt: now });
        return true;
    },
});

export const begin = action({
    args: {},
    handler: async (ctx): Promise<{ status: "complete"; secret: string; uri: string } | { status: "error"; error: "FORBIDDEN" }> =>
    {
        const me: ICaller | null = await ctx.runQuery(internal.TwoFactor.caller, {});
        if (!me || me.enabled)
        {
            return { status: "error" as const, error: "FORBIDDEN" as const };
        }
        const secret = me.secret ?? toBase32(crypto.getRandomValues(new Uint8Array(20)));
        await ctx.runMutation(internal.TwoFactor.store, { userID: me.userID, secret });
        const label = encodeURIComponent(`${ISSUER}:${me.email}`);
        return { status: "complete" as const, secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${ISSUER}&algorithm=SHA1&digits=6&period=30&image=${encodeURIComponent(ICON)}` };
    },
});

export const verify = action({
    args: { code: v.string() },
    handler: async (ctx, args): Promise<Result<"FORBIDDEN" | "RATE_LIMITED" | "INVALID_CODE">> =>
    {
        const me: ICaller | null = await ctx.runQuery(internal.TwoFactor.caller, {});
        if (!me?.secret)
        {
            return { status: "error" as const, error: "FORBIDDEN" as const };
        }
        if (!(await ctx.runMutation(internal.RateLimits.consume, { policy: "twoFactorPerUser", subject: me.userID })))
        {
            return { status: "error" as const, error: "RATE_LIMITED" as const };
        }
        const code = args.code.replace(/\s/g, "");
        const step = CODE.test(code) ? await matchingStep(me.secret, code, Date.now(), me.lastStep) : null;
        const confirmed = step !== null && await ctx.runMutation(internal.TwoFactor.confirm, { userID: me.userID, sessionID: me.sessionID, step });
        return confirmed ? { status: "complete" as const } : { status: "error" as const, error: "INVALID_CODE" as const };
    },
});

export const reset = internalMutation({
    args: { email: v.string() },
    returns: v.null(),
    handler: async (ctx, args) =>
    {
        const user = await ctx.db.query("users").withIndex("by_email", query => query.eq("email", normalizeEmail(args.email))).unique();
        if (!user)
        {
            throw new ConvexError("NOT_FOUND");
        }
        await clearTwoFactor(ctx, user._id);
        return null;
    },
});
