import { isEmail, normalizeEmail } from "@hara/accounts";
import { invitation, passwordReset } from "@hara/email";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalQuery, mutation, query, type ActionCtx, type QueryCtx } from "./_generated/server";
import { userWithRole } from "./Access";
import { issueTemporaryPassword } from "./Accounts";
import { record } from "./Audit";
import { sendEmail } from "./Mail";
import { deletePatientData } from "./Patients";

export const clinicians = query({
    args: {},
    handler: async (ctx) =>
    {
        if (!(await userWithRole(ctx, "maintainer")))
        {
            return null;
        }
        const users = await ctx.db.query("users").withIndex("by_role", query => query.eq("role", "clinician")).collect();
        return users
            .sort((first, second) => second._creationTime - first._creationTime)
            .map(user => ({
                id: user._id,
                name: user.name,
                email: user.email ?? "",
                status: user.lastActiveAt === undefined ? "invited" as const : "active" as const,
                addedAt: user._creationTime,
                lastActiveAt: user.lastActiveAt,
            }));
    },
});

export const caller = internalQuery({
    args: {},
    handler: async ctx => await userWithRole(ctx, "maintainer"),
});

async function requireMaintainer(ctx: ActionCtx): Promise<Doc<"users"> | null>
{
    return await ctx.runQuery(internal.Admin.caller, {});
}

export const addClinician = action({
    args: { name: v.string(), email: v.string() },
    handler: async (ctx, args) =>
    {
        const admin = await requireMaintainer(ctx);
        if (!admin)
        {
            return { status: "error" as const, error: "FORBIDDEN" as const };
        }
        const name = args.name.trim().replace(/\s+/g, " ");
        const email = normalizeEmail(args.email);
        if (name.length < 2 || name.length > 80 || !isEmail(email))
        {
            return { status: "error" as const, error: "INVALID" as const };
        }
        const userID = await ctx.runMutation(internal.Accounts.create, { name, email, role: "clinician", addedBy: admin._id });
        if (!userID)
        {
            return { status: "error" as const, error: "EMAIL_TAKEN" as const };
        }
        const password = await issueTemporaryPassword(ctx, userID);
        await ctx.runMutation(internal.Audit.log, { actorID: admin._id, action: "addClinician", subjectID: userID });
        const sent = await sendEmail(email, invitation(name, email, password));
        return sent ? { status: "complete" as const } : { status: "error" as const, error: "EMAIL_FAILED" as const };
    },
});

export const resetClinician = action({
    args: { userID: v.id("users") },
    handler: async (ctx, { userID }) =>
    {
        const admin = await requireMaintainer(ctx);
        if (!admin)
        {
            return { status: "error" as const, error: "FORBIDDEN" as const };
        }
        const clinician = await ctx.runQuery(internal.Accounts.byID, { userID });
        if (!clinician || clinician.role !== "clinician" || !clinician.email)
        {
            return { status: "error" as const, error: "NOT_FOUND" as const };
        }
        const password = await issueTemporaryPassword(ctx, userID);
        await ctx.runMutation(internal.Audit.log, { actorID: admin._id, action: "resetClinician", subjectID: userID });
        const email = clinician.lastActiveAt === undefined
            ? invitation(clinician.name, clinician.email, password)
            : passwordReset(clinician.name, clinician.email, password);
        const sent = await sendEmail(clinician.email, email);
        return sent ? { status: "complete" as const } : { status: "error" as const, error: "EMAIL_FAILED" as const };
    },
});

const LOG_LIMIT = 200;

export const patients = query({
    args: {},
    handler: async (ctx) =>
    {
        if (!(await userWithRole(ctx, "maintainer")))
        {
            return null;
        }
        const rows = await ctx.db.query("patients").collect();
        const list = await Promise.all(rows.map(async (patient) =>
        {
            const user = await ctx.db.get(patient.userID);
            const clinician = patient.clinicianID ? await ctx.db.get(patient.clinicianID) : null;
            return {
                id: patient.userID,
                name: user?.name ?? "",
                email: user?.email ?? "",
                clinician: clinician?.name ?? null,
                sessionCount: patient.summary?.sessionCount ?? 0,
                joinedAt: patient._creationTime,
                lastSessionAt: patient.summary?.lastSessionAt,
            };
        }));
        return list.sort((first, second) => second.joinedAt - first.joinedAt);
    },
});

export const deletePatient = mutation({
    args: { userID: v.id("users"), confirmation: v.string() },
    handler: async (ctx, { userID, confirmation }) =>
    {
        const admin = await userWithRole(ctx, "maintainer");
        if (!admin)
        {
            return { status: "error" as const, error: "FORBIDDEN" as const };
        }
        const user = await ctx.db.get(userID);
        if (!user || user.role !== "patient")
        {
            return { status: "error" as const, error: "NOT_FOUND" as const };
        }
        if (confirmation.trim().toLowerCase() !== user.name.trim().toLowerCase())
        {
            return { status: "error" as const, error: "MISMATCH" as const };
        }
        await record(ctx, { actorID: admin._id, action: "deletePatient", subjectID: userID });
        await deletePatientData(ctx, userID);
        return { status: "complete" as const };
    },
});

async function nameOf(ctx: QueryCtx, cache: Map<string, string | null>, userID: Id<"users"> | undefined): Promise<string | null>
{
    if (!userID)
    {
        return null;
    }
    if (!cache.has(userID))
    {
        cache.set(userID, (await ctx.db.get(userID))?.name ?? null);
    }
    return cache.get(userID) ?? null;
}

export const accessLog = query({
    args: {},
    handler: async (ctx) =>
    {
        if (!(await userWithRole(ctx, "maintainer")))
        {
            return null;
        }
        const entries = await ctx.db.query("accessLogs").withIndex("by_at").order("desc").take(LOG_LIMIT);
        const names = new Map<string, string | null>();
        return await Promise.all(entries.map(async (entry) =>
        {
            const patient = entry.patientID ? await ctx.db.get(entry.patientID) : null;
            return {
                id: entry._id,
                at: entry.at,
                action: entry.action,
                actor: await nameOf(ctx, names, entry.actorID),
                patient: entry.patientID ? await nameOf(ctx, names, patient?.userID) : undefined,
                subject: entry.subjectID ? await nameOf(ctx, names, entry.subjectID) : undefined,
            };
        }));
    },
});
