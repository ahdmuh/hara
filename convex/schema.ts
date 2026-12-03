import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const fingerCalibration = v.object({
    open: v.number(),
    relaxed: v.number(),
    fist: v.number(),
    forceZero: v.number(),
    forceMaximum: v.number(),
    tapRate: v.optional(v.number()),
});

export const role = v.union(v.literal("patient"), v.literal("clinician"), v.literal("maintainer"));

export const game = v.union(v.literal("rangeOfMotion"), v.literal("strength"), v.literal("speed"));

export const milestoneKind = v.union(
    v.literal("linked"),
    v.literal("first"),
    v.literal("sessions"),
    v.literal("difficulty"),
    v.literal("range"),
    v.literal("strength"),
    v.literal("speed"),
    v.literal("easterEgg"),
);

export const auditAction = v.union(
    v.literal("viewPatient"),
    v.literal("updateTargets"),
    v.literal("updateDescription"),
    v.literal("createCode"),
    v.literal("revokeCode"),
    v.literal("addClinician"),
    v.literal("resetClinician"),
    v.literal("deletePatient"),
);

export const verifyKind = v.union(v.literal("signUp"), v.literal("reset"));

export const targets = v.object({ rangeOfMotion: v.number(), strength: v.number(), speed: v.number() });

export const summary = v.object({
    sessionCount: v.number(),
    lastSessionAt: v.optional(v.number()),
    trends: v.object({ rangeOfMotion: v.array(v.number()), strength: v.array(v.number()), speed: v.array(v.number()) }),
});

export default defineSchema({
    users: defineTable({
        name: v.string(),
        email: v.optional(v.string()),
        role,
        passwordChangeRequired: v.boolean(),
        lastActiveAt: v.optional(v.number()),
        addedBy: v.optional(v.id("users")),
    })
        .index("by_email", ["email"])
        .index("by_role", ["role"]),

    patients: defineTable({
        userID: v.id("users"),
        clinicianID: v.optional(v.id("users")),
        linkedAt: v.optional(v.number()),
        birthday: v.string(),
        description: v.optional(v.string()),
        targets: v.optional(targets),
        summary: v.optional(summary),
    })
        .index("by_userID", ["userID"])
        .index("by_clinicianID", ["clinicianID"]),

    sessions: defineTable({
        patientID: v.id("patients"),
        localID: v.string(),
        game,
        startedAt: v.number(),
        endedAt: v.number(),
        score: v.number(),
        fingers: v.optional(v.array(v.number())),
    })
        .index("by_patientID_startedAt", ["patientID", "startedAt"])
        .index("by_patientID_game_startedAt", ["patientID", "game", "startedAt"])
        .index("by_localID", ["localID"]),

    milestones: defineTable({
        patientID: v.id("patients"),
        kind: milestoneKind,
        count: v.optional(v.number()),
        achievedAt: v.number(),
    })
        .index("by_patientID_achievedAt", ["patientID", "achievedAt"]),

    calibrations: defineTable({
        patientID: v.id("patients"),
        localID: v.string(),
        takenAt: v.number(),
        fingers: v.object({
            thumb: fingerCalibration,
            index: fingerCalibration,
            middle: fingerCalibration,
            ring: fingerCalibration,
            pinky: fingerCalibration,
        }),
    })
        .index("by_patientID_takenAt", ["patientID", "takenAt"])
        .index("by_localID", ["localID"]),

    rateLimits: defineTable({
        key: v.string(),
        windowStart: v.number(),
        count: v.number(),
    })
        .index("by_key", ["key"]),

    accessLogs: defineTable({
        actorID: v.id("users"),
        action: auditAction,
        patientID: v.optional(v.id("patients")),
        subjectID: v.optional(v.id("users")),
        at: v.number(),
    })
        .index("by_patientID_at", ["patientID", "at"])
        .index("by_actorID_at", ["actorID", "at"])
        .index("by_at", ["at"]),

    verifyCodes: defineTable({
        email: v.string(),
        kind: verifyKind,
        hash: v.string(),
        expiresAt: v.number(),
        attempts: v.number(),
        verifiedAt: v.optional(v.number()),
    })
        .index("by_email_kind", ["email", "kind"]),

    twoFactor: defineTable({
        userID: v.id("users"),
        secret: v.string(),
        enabledAt: v.optional(v.number()),
        lastStep: v.optional(v.number()),
    })
        .index("by_userID", ["userID"]),

    verifiedSessions: defineTable({
        sessionID: v.string(),
        userID: v.id("users"),
        verifiedAt: v.number(),
    })
        .index("by_sessionID", ["sessionID"])
        .index("by_userID", ["userID"]),

    linkCodes: defineTable({
        clinicianID: v.id("users"),
        code: v.string(),
        expiresAt: v.number(),
        status: v.union(v.literal("pending"), v.literal("used"), v.literal("revoked")),
        usedBy: v.optional(v.id("patients")),
    })
        .index("by_code_status", ["code", "status"])
        .index("by_clinicianID_status", ["clinicianID", "status"]),
});
