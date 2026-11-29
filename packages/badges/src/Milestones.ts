export type MilestoneGroup = "progress" | "performance" | "secret";

export const MILESTONES = {
    linked: { title: "Linked to Clinician", group: "progress" },
    first: { title: "First Session", group: "progress" },
    sessions: { title: "Sessions", group: "progress" },
    difficulty: { title: "Unlocked Medium Difficulty", group: "progress" },
    range: { title: "Range of Motion Above 60%", group: "performance" },
    strength: { title: "Strength Above 12 N", group: "performance" },
    speed: { title: "Speed Above 3.6 Taps/s", group: "performance" },
    easterEgg: { title: "Found a Secret", group: "secret" },
} as const satisfies Record<string, { title: string; group: MilestoneGroup }>;

export type MilestoneKind = keyof typeof MILESTONES;

export interface IMilestone
{
    kind: MilestoneKind;
    count?: number;
}

export const SESSION_TIERS = [10, 25, 50] as const;

export function milestoneTitle(milestone: IMilestone): string
{
    return milestone.kind === "sessions" ? `${milestone.count ?? 0} Sessions` : MILESTONES[milestone.kind].title;
}

export function milestoneKey(milestone: IMilestone): string
{
    return milestone.count === undefined ? milestone.kind : `${milestone.kind}${milestone.count}`;
}
