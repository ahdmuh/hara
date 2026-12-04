import { generateLinkCode, MAXIMUM_DESCRIPTION, normalizeLinkCode } from "@hara/accounts";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireRole, userWithRole } from "./Access";
import { record } from "./Audit";
import { targets as targetsValidator } from "./schema";

const DAY = 86_400_000;
const PIN_DAYS = 30;
const DEFAULT_TARGETS = { rangeOfMotion: 70, strength: 60, speed: 80 };
const EMPTY_TRENDS = { rangeOfMotion: [], strength: [], speed: [] };

function age(birthday: string): number | null
{
    const born = Date.parse(birthday);
    return Number.isNaN(born) ? null : Math.floor((Date.now() - born) / (365.25 * DAY));
}

function rangePercent(open: number, fist: number): number
{
    return Math.round(Math.min(100, (Math.abs(fist - open) / 1023) * 100));
}

async function ownedPatient(ctx: QueryCtx, clinicianID: Id<"users">, patientID: Id<"patients">): Promise<Doc<"patients">>
{
    const patient = await ctx.db.get(patientID);
    if (!patient || patient.clinicianID !== clinicianID)
    {
        throw new ConvexError("NOT_FOUND");
    }
    return patient;
}

export const patients = query({
    args: {},
    handler: async (ctx) =>
    {
        const clinician = await userWithRole(ctx, "clinician");
        if (!clinician)
        {
            return null;
        }
        const linked = await ctx.db.query("patients").withIndex("by_clinicianID", query => query.eq("clinicianID", clinician._id)).collect();
        return await Promise.all(linked.map(async (patient) =>
        {
            const user = await ctx.db.get(patient.userID);
            const milestone = await ctx.db.query("milestones").withIndex("by_patientID_achievedAt", query => query.eq("patientID", patient._id)).order("desc").first();
            return {
                id: patient._id,
                name: user?.name ?? "Unknown",
                email: user?.email ?? "",
                description: patient.description ?? "",
                age: age(patient.birthday),
                lastSession: patient.summary?.lastSessionAt,
                sessionCount: patient.summary?.sessionCount ?? 0,
                trends: patient.summary?.trends ?? EMPTY_TRENDS,
                milestone: milestone ? { kind: milestone.kind, count: milestone.count, achievedAt: milestone.achievedAt } : null,
            };
        }));
    },
});

export const patient = query({
    args: { patientID: v.string() },
    handler: async (ctx, args) =>
    {
        const clinician = await userWithRole(ctx, "clinician");
        if (!clinician)
        {
            return null;
        }
        const patientID = ctx.db.normalizeId("patients", args.patientID);
        if (!patientID)
        {
            return null;
        }
        const record = await ctx.db.get(patientID);
        if (!record || record.clinicianID !== clinician._id)
        {
            return null;
        }
        const user = await ctx.db.get(record.userID);
        const sessions = await ctx.db.query("sessions").withIndex("by_patientID_startedAt", query => query.eq("patientID", patientID)).order("desc").take(500);
        const milestones = await ctx.db.query("milestones").withIndex("by_patientID_achievedAt", query => query.eq("patientID", patientID)).order("desc").collect();
        const calibrations = await ctx.db.query("calibrations").withIndex("by_patientID_takenAt", query => query.eq("patientID", patientID)).order("desc").take(24);
        return {
            id: record._id,
            name: user?.name ?? "Unknown",
            email: user?.email ?? "",
            description: record.description ?? "",
            age: age(record.birthday),
            linkedAt: record.linkedAt ?? record._creationTime,
            targets: record.targets ?? DEFAULT_TARGETS,
            sessions: sessions.map(session => ({
                id: session._id,
                game: session.game,
                startedAt: session.startedAt,
                minutes: Math.max(1, Math.round((session.endedAt - session.startedAt) / 60_000)),
                score: session.score,
                fingers: session.fingers ?? [],
            })),
            milestones: milestones.map(milestone => ({ kind: milestone.kind, count: milestone.count, achievedAt: milestone.achievedAt })),
            calibrations: calibrations.map(calibration => ({
                takenAt: calibration.takenAt,
                range: Object.values(calibration.fingers).map(finger => rangePercent(finger.open, finger.fist)),
            })),
        };
    },
});

export const setTargets = mutation({
    args: { patientID: v.id("patients"), targets: targetsValidator },
    handler: async (ctx, args) =>
    {
        const clinician = await requireRole(ctx, "clinician");
        await ownedPatient(ctx, clinician._id, args.patientID);
        const valid = Object.values(args.targets).every(value => Number.isInteger(value) && value >= 20 && value <= 100);
        if (!valid)
        {
            throw new ConvexError("INVALID_TARGETS");
        }
        await ctx.db.patch(args.patientID, { targets: args.targets });
        await record(ctx, { actorID: clinician._id, action: "updateTargets", patientID: args.patientID });
        return null;
    },
});

export const setDescription = mutation({
    args: { patientID: v.id("patients"), description: v.string() },
    returns: v.null(),
    handler: async (ctx, args) =>
    {
        const clinician = await requireRole(ctx, "clinician");
        await ownedPatient(ctx, clinician._id, args.patientID);
        const description = args.description.replace(/\s+/g, " ").trim();
        if (description.length > MAXIMUM_DESCRIPTION)
        {
            throw new ConvexError("INVALID_DESCRIPTION");
        }
        await ctx.db.patch(args.patientID, { description: description || undefined });
        await record(ctx, { actorID: clinician._id, action: "updateDescription", patientID: args.patientID });
        return null;
    },
});

export const viewPatient = mutation({
    args: { patientID: v.string() },
    returns: v.null(),
    handler: async (ctx, args) =>
    {
        const clinician = await requireRole(ctx, "clinician");
        const patientID = ctx.db.normalizeId("patients", args.patientID);
        if (!patientID)
        {
            throw new ConvexError("NOT_FOUND");
        }
        await ownedPatient(ctx, clinician._id, patientID);
        await record(ctx, { actorID: clinician._id, action: "viewPatient", patientID });
        return null;
    },
});

export const pins = query({
    args: {},
    handler: async (ctx) =>
    {
        const clinician = await userWithRole(ctx, "clinician");
        if (!clinician)
        {
            return null;
        }
        const pending = await ctx.db.query("linkCodes").withIndex("by_clinicianID_status", query => query.eq("clinicianID", clinician._id).eq("status", "pending")).collect();
        const now = Date.now();
        return pending
            .filter(pin => pin.expiresAt > now)
            .sort((first, second) => second._creationTime - first._creationTime)
            .map(pin => ({ code: pin.code, createdAt: pin._creationTime, expiresAt: pin.expiresAt }));
    },
});

export const createPin = mutation({
    args: {},
    handler: async (ctx) =>
    {
        const clinician = await requireRole(ctx, "clinician");
        const open = await ctx.db.query("linkCodes").withIndex("by_clinicianID_status", query => query.eq("clinicianID", clinician._id).eq("status", "pending")).collect();
        if (open.length >= 50)
        {
            throw new ConvexError("TOO_MANY_PINS");
        }
        for (let attempt = 0; attempt < 20; attempt++)
        {
            const code = generateLinkCode();
            const taken = await ctx.db.query("linkCodes").withIndex("by_code_status", query => query.eq("code", code).eq("status", "pending")).first();
            if (!taken)
            {
                const expiresAt = Date.now() + PIN_DAYS * DAY;
                await ctx.db.insert("linkCodes", { clinicianID: clinician._id, code, expiresAt, status: "pending" });
                await record(ctx, { actorID: clinician._id, action: "createCode" });
                return { code, expiresAt };
            }
        }
        throw new ConvexError("PIN_UNAVAILABLE");
    },
});

export const revokePin = mutation({
    args: { code: v.string() },
    handler: async (ctx, args) =>
    {
        const clinician = await requireRole(ctx, "clinician");
        const code = normalizeLinkCode(args.code) ?? args.code;
        const pin = await ctx.db.query("linkCodes").withIndex("by_code_status", query => query.eq("code", code).eq("status", "pending")).first();
        if (!pin || pin.clinicianID !== clinician._id)
        {
            throw new ConvexError("NOT_FOUND");
        }
        await ctx.db.patch(pin._id, { status: "revoked" });
        await record(ctx, { actorID: clinician._id, action: "revokeCode" });
        return null;
    },
});

const LOG_LIMIT = 200;

export const accessLog = query({
    args: {},
    handler: async (ctx) =>
    {
        const clinician = await userWithRole(ctx, "clinician");
        if (!clinician)
        {
            return null;
        }
        const linked = await ctx.db.query("patients").withIndex("by_clinicianID", query => query.eq("clinicianID", clinician._id)).collect();
        const batches = await Promise.all([
            ctx.db.query("accessLogs").withIndex("by_actorID_at", query => query.eq("actorID", clinician._id)).order("desc").take(LOG_LIMIT),
            ...linked.map(patient => ctx.db.query("accessLogs").withIndex("by_patientID_at", query => query.eq("patientID", patient._id)).order("desc").take(LOG_LIMIT)),
        ]);
        const unique = new Map(batches.flat().map(entry => [entry._id, entry]));
        const entries = [...unique.values()].sort((first, second) => second.at - first.at).slice(0, LOG_LIMIT);
        const names = new Map<Id<"users">, string | null>();
        const nameOf = async (userID: Id<"users"> | undefined) =>
        {
            if (!userID)
            {
                return null;
            }
            if (!names.has(userID))
            {
                names.set(userID, (await ctx.db.get(userID))?.name ?? null);
            }
            return names.get(userID) ?? null;
        };
        return await Promise.all(entries.map(async (entry) =>
        {
            const patient = entry.patientID ? await ctx.db.get(entry.patientID) : null;
            return {
                id: entry._id,
                at: entry.at,
                action: entry.action,
                actor: await nameOf(entry.actorID),
                patient: entry.patientID ? await nameOf(patient?.userID) : undefined,
                subject: entry.subjectID ? await nameOf(entry.subjectID) : undefined,
            };
        }));
    },
});
