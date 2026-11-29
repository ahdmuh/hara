import { failedRules, isEmail, MAXIMUM_LENGTH, MINIMUM_LENGTH, normalizeEmail, PATIENT_MINIMUM_LENGTH, timesLeaked } from "@hara/accounts";
import { emailCode, type CodePurpose } from "@hara/email";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from "./_generated/server";
import { sendEmail } from "./Mail";
import { allowlisted, callerAddress, networkOf } from "./RateLimits";
import { codePurpose } from "./schema";

const MINUTE = 60_000;

export const CODE_MINUTES = 15;
export const VERIFIED_MINUTES = 60;
export const MAXIMUM_ATTEMPTS = 5;

type CodeError = "INVALID_EMAIL" | "EMAIL_TAKEN" | "RATE_LIMITED" | "EMAIL_FAILED" | "INVALID_EMAIL_CODE" | "WEAK_PASSWORD" | "BREACHED_PASSWORD";

export type CodeResult = { status: "complete" } | { status: "error"; error: CodeError };

const COMPLETE = { status: "complete" } as const;

function failed(error: CodeError): CodeResult
{
    return { status: "error", error };
}

export function newCode(): string
{
    const [value = 0] = crypto.getRandomValues(new Uint32Array(1));
    return String(value % 1_000_000).padStart(6, "0");
}

export async function hashCode(email: string, purpose: CodePurpose, code: string): Promise<string>
{
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${purpose}:${email}:${code.trim()}`));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function checkCode(ctx: MutationCtx, email: string, purpose: CodePurpose, hash: string): Promise<Doc<"verificationCodes"> | null>
{
    const row = await ctx.db.query("verificationCodes").withIndex("by_email_purpose", query => query.eq("email", email).eq("purpose", purpose)).first();
    if (!row || row.expiresAt <= Date.now() || row.attempts >= MAXIMUM_ATTEMPTS)
    {
        return null;
    }
    if (row.hash !== hash)
    {
        await ctx.db.patch(row._id, { attempts: row.attempts + 1 });
        return null;
    }
    return row;
}

export async function claimSignUp(ctx: MutationCtx, email: string): Promise<boolean>
{
    const row = await ctx.db.query("verificationCodes").withIndex("by_email_purpose", query => query.eq("email", email).eq("purpose", "signUp")).first();
    if (!row?.verifiedAt || Date.now() - row.verifiedAt >= VERIFIED_MINUTES * MINUTE)
    {
        return false;
    }
    await ctx.db.delete(row._id);
    return true;
}

async function allowed(ctx: ActionCtx, email: string): Promise<boolean>
{
    const address = await callerAddress(ctx);
    if (address && !allowlisted(address) && !(await ctx.runMutation(internal.RateLimits.consume, { policy: "emailCodePerAddress", subject: networkOf(address) })))
    {
        return false;
    }
    return await ctx.runMutation(internal.RateLimits.consume, { policy: "emailCodePerEmail", subject: email })
        && await ctx.runMutation(internal.RateLimits.consume, { policy: "emailCodeOverall", subject: "all" });
}

async function deliver(ctx: ActionCtx, email: string, name: string, purpose: CodePurpose): Promise<boolean>
{
    const code = newCode();
    await ctx.runMutation(internal.VerificationCodes.store, { email, purpose, hash: await hashCode(email, purpose, code) });
    return await sendEmail(email, emailCode(name, purpose, code));
}

export const store = internalMutation({
    args: { email: v.string(), purpose: codePurpose, hash: v.string() },
    returns: v.null(),
    handler: async (ctx, { email, purpose, hash }) =>
    {
        const existing = await ctx.db.query("verificationCodes").withIndex("by_email_purpose", query => query.eq("email", email).eq("purpose", purpose)).collect();
        await Promise.all(existing.map(row => ctx.db.delete(row._id)));
        await ctx.db.insert("verificationCodes", { email, purpose, hash, expiresAt: Date.now() + CODE_MINUTES * MINUTE, attempts: 0 });
        return null;
    },
});

export const userByEmail = internalQuery({
    args: { email: v.string() },
    handler: async (ctx, { email }) => await ctx.db.query("users").withIndex("by_email", query => query.eq("email", email)).unique(),
});

export const startSignUp = action({
    args: { name: v.string(), email: v.string() },
    handler: async (ctx, args): Promise<CodeResult> =>
    {
        const email = normalizeEmail(args.email);
        if (!isEmail(email))
        {
            return failed("INVALID_EMAIL");
        }
        if (await ctx.runQuery(internal.VerificationCodes.userByEmail, { email }))
        {
            return failed("EMAIL_TAKEN");
        }
        if (!(await allowed(ctx, email)))
        {
            return failed("RATE_LIMITED");
        }
        return (await deliver(ctx, email, args.name.trim() || "there", "signUp")) ? COMPLETE : failed("EMAIL_FAILED");
    },
});

export const confirmSignUp = internalMutation({
    args: { email: v.string(), hash: v.string() },
    returns: v.boolean(),
    handler: async (ctx, { email, hash }) =>
    {
        const row = await checkCode(ctx, email, "signUp", hash);
        if (!row)
        {
            return false;
        }
        await ctx.db.patch(row._id, { verifiedAt: Date.now() });
        return true;
    },
});

export const verifySignUp = action({
    args: { email: v.string(), code: v.string() },
    handler: async (ctx, args): Promise<CodeResult> =>
    {
        const email = normalizeEmail(args.email);
        const confirmed = await ctx.runMutation(internal.VerificationCodes.confirmSignUp, { email, hash: await hashCode(email, "signUp", args.code) });
        return confirmed ? COMPLETE : failed("INVALID_EMAIL_CODE");
    },
});

export const requestReset = action({
    args: { email: v.string() },
    handler: async (ctx, args): Promise<CodeResult> =>
    {
        const email = normalizeEmail(args.email);
        if (!isEmail(email))
        {
            return failed("INVALID_EMAIL");
        }
        if (!(await allowed(ctx, email)))
        {
            return failed("RATE_LIMITED");
        }
        const user = await ctx.runQuery(internal.VerificationCodes.userByEmail, { email });
        if (user)
        {
            await deliver(ctx, email, user.name, "reset");
        }
        return COMPLETE;
    },
});

export const applyReset = internalMutation({
    args: { email: v.string(), hash: v.string(), password: v.string(), minimumLength: v.number() },
    handler: async (ctx, { email, hash, password, minimumLength }): Promise<CodeResult> =>
    {
        const row = await checkCode(ctx, email, "reset", hash);
        const user = row ? await ctx.db.query("users").withIndex("by_email", query => query.eq("email", email)).unique() : null;
        if (!row || !user)
        {
            return failed("INVALID_EMAIL_CODE");
        }
        const set = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
            userId: user._id,
            password,
            minimumLength,
        });
        if (!set.success)
        {
            return failed("WEAK_PASSWORD");
        }
        await ctx.db.delete(row._id);
        await ctx.db.patch(user._id, { passwordChangeRequired: false });
        const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId: user._id });
        await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: sessions.map(session => session.sessionId) });
        return COMPLETE;
    },
});

export const resetPassword = action({
    args: { email: v.string(), code: v.string(), password: v.string() },
    handler: async (ctx, args): Promise<CodeResult> =>
    {
        const email = normalizeEmail(args.email);
        const user = await ctx.runQuery(internal.VerificationCodes.userByEmail, { email });
        const staff = !!user && user.role !== "patient";
        const minimumLength = staff ? MINIMUM_LENGTH : PATIENT_MINIMUM_LENGTH;
        if (args.password.length < minimumLength || args.password.length > MAXIMUM_LENGTH || (staff && failedRules(args.password, email).length > 0))
        {
            return failed("WEAK_PASSWORD");
        }
        if (((await timesLeaked(args.password)) ?? 0) > 0)
        {
            return failed("BREACHED_PASSWORD");
        }
        return await ctx.runMutation(internal.VerificationCodes.applyReset, { email, hash: await hashCode(email, "reset", args.code), password: args.password, minimumLength });
    },
});
