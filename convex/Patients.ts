import { getAuthUserId } from "@convex-dev/auth/server";
import { filterName, isEmail, MAXIMUM_LENGTH, nameError, normalizeEmail, normalizeLinkCode, PATIENT_MINIMUM_LENGTH, timesLeaked } from "@hara/accounts";
import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, query, type MutationCtx } from "./_generated/server";
import { userWithRole } from "./Access";
import { claimSignUp } from "./VerifyCodes";
import { allowlisted, callerAddress, networkOf } from "./RateLimits";

const FIRST_YEAR = 1900;
const DEFAULT_TARGETS = { rangeOfMotion: 70, strength: 60, speed: 80 };

function validBirthday(value: string): boolean
{
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match)
    {
        return false;
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return real && year >= FIRST_YEAR && date.getTime() <= Date.now();
}

async function redeem(ctx: MutationCtx, input: string, patientID: Id<"patients">): Promise<void>
{
    const code = normalizeLinkCode(input);
    const pin = code
        ? await ctx.db.query("linkCodes").withIndex("by_code_status", query => query.eq("code", code).eq("status", "pending")).first()
        : null;
    if (!pin || pin.expiresAt <= Date.now())
    {
        throw new ConvexError("INVALID_CODE");
    }
    await ctx.db.patch(patientID, { clinicianID: pin.clinicianID, linkedAt: Date.now() });
    await ctx.db.patch(pin._id, { status: "used", usedBy: patientID });
    await ctx.db.insert("milestones", { patientID, kind: "linked", achievedAt: Date.now() });
}

export const createPatient = internalMutation({
    args: { name: v.string(), email: v.string(), birthday: v.string(), code: v.optional(v.string()) },
    returns: v.object({ userID: v.id("users"), username: v.string() }),
    handler: async (ctx, args) =>
    {
        const existing = await ctx.db.query("users").withIndex("by_email", query => query.eq("email", args.email)).unique();
        if (existing)
        {
            throw new ConvexError("EMAIL_TAKEN");
        }
        if (!(await claimSignUp(ctx, args.email)))
        {
            throw new ConvexError("EMAIL_NOT_VERIFIED");
        }
        const userID = await ctx.db.insert("users", { name: args.name, email: args.email, role: "patient", passwordChangeRequired: false });
        await ctx.runMutation(components.auth.public.markUserIdCreated, { userId: userID });
        const set = await ctx.runMutation(components.authUsername.public.setUsername, { userId: userID, username: args.email });
        if (!set.success)
        {
            throw new ConvexError("EMAIL_TAKEN");
        }
        const username = args.email;
        const patientID = await ctx.db.insert("patients", { userID, birthday: args.birthday });
        if (args.code)
        {
            await redeem(ctx, args.code, patientID);
        }
        return { userID, username };
    },
});

export async function deletePatientData(ctx: MutationCtx, userID: Id<"users">): Promise<void>
{
    const patient = await ctx.db.query("patients").withIndex("by_userID", query => query.eq("userID", userID)).unique();
    if (patient)
    {
        const owned = await Promise.all([
            ctx.db.query("sessions").withIndex("by_patientID_startedAt", query => query.eq("patientID", patient._id)).collect(),
            ctx.db.query("calibrations").withIndex("by_patientID_takenAt", query => query.eq("patientID", patient._id)).collect(),
            ctx.db.query("milestones").withIndex("by_patientID_achievedAt", query => query.eq("patientID", patient._id)).collect(),
        ]);
        await Promise.all(owned.flat().map(document => ctx.db.delete(document._id)));
        if (patient.clinicianID)
        {
            const clinicianID = patient.clinicianID;
            const used = await ctx.db.query("linkCodes").withIndex("by_clinicianID_status", query => query.eq("clinicianID", clinicianID).eq("status", "used")).collect();
            await Promise.all(used.filter(code => code.usedBy === patient._id).map(code => ctx.db.patch(code._id, { usedBy: undefined })));
        }
        await ctx.db.delete(patient._id);
    }
    const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId: userID });
    await ctx.runMutation(components.auth.public.revokeSessions, { sessionIds: sessions.map(session => session.sessionId) });
    await ctx.runMutation(components.authUsername.public.deleteUsername, { userId: userID });
    const email = (await ctx.db.get(userID))?.email;
    const codes = email ? await ctx.db.query("verifyCodes").withIndex("by_email_kind", query => query.eq("email", email)).collect() : [];
    await Promise.all(codes.map(code => ctx.db.delete(code._id)));
    await ctx.db.delete(userID);
}

export const deleteByEmail = internalMutation({
    args: { email: v.string() },
    returns: v.boolean(),
    handler: async (ctx, { email }) =>
    {
        const user = await ctx.db.query("users").withIndex("by_email", query => query.eq("email", normalizeEmail(email))).unique();
        if (!user || user.role !== "patient")
        {
            return false;
        }
        await deletePatientData(ctx, user._id);
        return true;
    },
});

export const removePatient = internalMutation({
    args: { userID: v.id("users") },
    returns: v.null(),
    handler: async (ctx, { userID }) =>
    {
        await deletePatientData(ctx, userID);
        return null;
    },
});

export const checkPassword = action({
    args: { password: v.string() },
    handler: async (_ctx, { password }): Promise<{ status: "complete" } | { status: "error"; error: "INVALID_PASSWORD" | "BREACHED_PASSWORD" }> =>
    {
        if (password.length < PATIENT_MINIMUM_LENGTH || password.length > MAXIMUM_LENGTH)
        {
            return { status: "error", error: "INVALID_PASSWORD" };
        }
        if (((await timesLeaked(password)) ?? 0) > 0)
        {
            return { status: "error", error: "BREACHED_PASSWORD" };
        }
        return { status: "complete" };
    },
});

export const register = action({
    args: { name: v.string(), email: v.string(), birthday: v.string(), password: v.string(), code: v.optional(v.string()) },
    returns: v.object({ username: v.string() }),
    handler: async (ctx, args): Promise<{ username: string }> =>
    {
        const name = filterName(args.name).trim();
        if (name !== args.name.trim() || nameError(name))
        {
            throw new ConvexError("INVALID_NAME");
        }
        const email = normalizeEmail(args.email);
        if (!isEmail(email))
        {
            throw new ConvexError("INVALID_EMAIL");
        }
        if (!validBirthday(args.birthday))
        {
            throw new ConvexError("INVALID_BIRTHDAY");
        }
        if (args.password.length < PATIENT_MINIMUM_LENGTH || args.password.length > MAXIMUM_LENGTH)
        {
            throw new ConvexError("INVALID_PASSWORD");
        }
        if (((await timesLeaked(args.password)) ?? 0) > 0)
        {
            throw new ConvexError("BREACHED_PASSWORD");
        }
        const address = await callerAddress(ctx);
        const nearby = address && !allowlisted(address)
            ? await ctx.runMutation(internal.RateLimits.consume, { policy: "registerPerAddress", subject: networkOf(address) })
            : true;
        if (!nearby || !(await ctx.runMutation(internal.RateLimits.consume, { policy: "registerOverall", subject: "all" })))
        {
            throw new ConvexError("RATE_LIMITED");
        }
        const code = args.code?.trim() ? args.code : undefined;
        const created: { userID: Id<"users">; username: string } = await ctx.runMutation(internal.Patients.createPatient, { name, email, birthday: args.birthday, code });
        const { userID, username } = created;
        const set = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
            userId: userID,
            password: args.password,
            minimumLength: PATIENT_MINIMUM_LENGTH,
        });
        if (!set.success)
        {
            await ctx.runMutation(internal.Patients.removePatient, { userID });
            throw new ConvexError("INVALID_PASSWORD");
        }
        return { username };
    },
});

export const link = internalMutation({
    args: { userID: v.id("users"), code: v.string() },
    returns: v.null(),
    handler: async (ctx, { userID, code }) =>
    {
        const user = await ctx.db.get(userID);
        const patient = user?.role === "patient"
            ? await ctx.db.query("patients").withIndex("by_userID", query => query.eq("userID", userID)).unique()
            : null;
        if (!patient)
        {
            throw new ConvexError("FORBIDDEN");
        }
        if (patient.clinicianID)
        {
            throw new ConvexError("ALREADY_LINKED");
        }
        await redeem(ctx, code, patient._id);
        return null;
    },
});

export const currentUser = internalQuery({
    args: {},
    returns: v.union(v.id("users"), v.null()),
    handler: async ctx => getAuthUserId(ctx),
});

export const linkClinician = action({
    args: { code: v.string() },
    returns: v.null(),
    handler: async (ctx, { code }): Promise<null> =>
    {
        const userID: Id<"users"> | null = await ctx.runQuery(internal.Patients.currentUser, {});
        if (!userID)
        {
            throw new ConvexError("FORBIDDEN");
        }
        const allowed = await ctx.runMutation(internal.RateLimits.consume, { policy: "linkPerPatient", subject: userID });
        if (!allowed)
        {
            throw new ConvexError("RATE_LIMITED");
        }
        await ctx.runMutation(internal.Patients.link, { userID, code });
        return null;
    },
});

export const profile = query({
    args: {},
    handler: async (ctx) =>
    {
        const user = await userWithRole(ctx, "patient");
        if (!user)
        {
            return null;
        }
        const patient = await ctx.db.query("patients").withIndex("by_userID", query => query.eq("userID", user._id)).unique();
        if (!patient)
        {
            return null;
        }
        const milestones = await ctx.db.query("milestones").withIndex("by_patientID_achievedAt", query => query.eq("patientID", patient._id)).collect();
        return {
            name: user.name,
            linked: !!patient.clinicianID,
            email: user.email ?? null,
            targets: patient.targets ?? DEFAULT_TARGETS,
            milestones: milestones.map(milestone => ({ kind: milestone.kind, count: milestone.count })),
        };
    },
});
