export type MilestoneGroup = "progress" | "performance" | "secret";

export const MILESTONES = {
    linked: { title: "Linked to Clinician", group: "progress" },
    first: { title: "First Session", group: "progress" },
    sessions10: { title: "10 Sessions", group: "progress" },
    sessions25: { title: "25 Sessions", group: "progress" },
    sessions50: { title: "50 Sessions", group: "progress" },
    difficulty: { title: "Unlocked Medium Difficulty", group: "progress" },
    range: { title: "Range of Motion Above 60%", group: "performance" },
    strength: { title: "Strength Above 12 N", group: "performance" },
    speed: { title: "Speed Above 3.6 Taps/s", group: "performance" },
    easterEgg: { title: "Found a Secret", group: "secret" },
} as const satisfies Record<string, { title: string; group: MilestoneGroup }>;

export type MilestoneKind = keyof typeof MILESTONES;
