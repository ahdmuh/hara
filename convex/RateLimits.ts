import { v } from "convex/values";
import { internalMutation, type ActionCtx, type MutationCtx } from "./_generated/server";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const POLICIES = {
    registerPerAddress: { maximum: 3, window: DAY },
    registerOverall: { maximum: 100, window: HOUR },
    linkPerPatient: { maximum: 8, window: HOUR },
    twoFactorPerUser: { maximum: 5, window: 15 * MINUTE },
    emailCodePerEmail: { maximum: 3, window: 15 * MINUTE },
    emailCodePerAddress: { maximum: 10, window: HOUR },
    emailCodeOverall: { maximum: 80, window: DAY },
} as const;

export type Policy = keyof typeof POLICIES;

const policy = v.union(...Object.keys(POLICIES).map(name => v.literal(name as Policy)));

export function networkOf(address: string): string
{
    if (!address.includes(":"))
    {
        return address;
    }
    const [head = "", tail = ""] = address.toLowerCase().split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
    return `${groups.slice(0, 4).map(group => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export function allowlisted(address: string): boolean
{
    return (process.env.RATE_LIMIT_ALLOWLIST ?? "")
        .split(",")
        .map(entry => entry.trim())
        .some(entry => entry !== "" && (entry === address || entry === networkOf(address)));
}

export async function callerAddress(ctx: ActionCtx): Promise<string | null>
{
    try
    {
        return (await ctx.meta.getRequestMetadata()).ip;
    }
    catch
    {
        return null;
    }
}

export async function take(ctx: MutationCtx, name: Policy, subject: string): Promise<boolean>
{
    const { maximum, window } = POLICIES[name];
    const key = `${name}:${subject}`;
    const now = Date.now();
    const bucket = await ctx.db.query("rateLimits").withIndex("by_key", query => query.eq("key", key)).unique();
    if (!bucket || now - bucket.windowStart >= window)
    {
        if (bucket)
        {
            await ctx.db.patch(bucket._id, { windowStart: now, count: 1 });
        }
        else
        {
            await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
        }
        return true;
    }
    if (bucket.count >= maximum)
    {
        return false;
    }
    await ctx.db.patch(bucket._id, { count: bucket.count + 1 });
    return true;
}

export const consume = internalMutation({
    args: { policy, subject: v.string() },
    returns: v.boolean(),
    handler: async (ctx, args) => await take(ctx, args.policy, args.subject),
});
