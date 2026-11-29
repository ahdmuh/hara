import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

const TREND_LENGTH = 12;
const GAMES = ["rangeOfMotion", "strength", "speed"] as const;

function average(values: number[] | undefined): number
{
    return values && values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

export async function summarize(ctx: MutationCtx, patient: Doc<"patients">, added: number, latest: number): Promise<void>
{
    const recent = await Promise.all(GAMES.map(game => ctx.db
        .query("sessions")
        .withIndex("by_patientID_game_startedAt", query => query.eq("patientID", patient._id).eq("game", game))
        .order("desc")
        .take(TREND_LENGTH)));
    const [rangeOfMotion = [], strength = [], speed = []] = recent.map(sessions => sessions.reverse().map(session => average(session.fingers)));
    await ctx.db.patch(patient._id, {
        summary: {
            sessionCount: (patient.summary?.sessionCount ?? 0) + added,
            lastSessionAt: Math.max(patient.summary?.lastSessionAt ?? 0, latest),
            trends: { rangeOfMotion, strength, speed },
        },
    });
}
