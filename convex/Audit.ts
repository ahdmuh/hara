import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { auditAction } from "./schema";

export interface IAuditEntry
{
    actorID: Id<"users">;
    action: typeof auditAction.type;
    patientID?: Id<"patients">;
    subjectID?: Id<"users">;
}

export async function record(ctx: MutationCtx, entry: IAuditEntry): Promise<void>
{
    await ctx.db.insert("accessLogs", { ...entry, at: Date.now() });
}

export const log = internalMutation({
    args: { actorID: v.id("users"), action: auditAction, patientID: v.optional(v.id("patients")), subjectID: v.optional(v.id("users")) },
    returns: v.null(),
    handler: async (ctx, entry) =>
    {
        await record(ctx, entry);
        return null;
    },
});
