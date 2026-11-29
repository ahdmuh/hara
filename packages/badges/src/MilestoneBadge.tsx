import { useId, type ReactNode } from "react";
import type { IMilestone, MilestoneKind } from "./Milestones";

interface IStyle
{
    from: string;
    to: string;
    ink: string;
    shape: "hexagon" | "circle" | "medal" | "shield" | "square";
    glyph: ReactNode;
}

const NUMBER = { fontFamily: "var(--figure)", fontWeight: 700, fontSize: 11, textAnchor: "middle" } as const;

const BRONZE = { at: 0, from: "#e8a46c", to: "#8a4b22", ink: "#fff7ed" };

const MEDALS = [
    { at: 50, from: "#fde047", to: "#ca8a04", ink: "#422006" },
    { at: 25, from: "#f3f4f6", to: "#9ca3af", ink: "#1f2937" },
    BRONZE,
];

function medal(count: number): IStyle
{
    const tone = MEDALS.find(entry => count >= entry.at) ?? BRONZE;
    return {
        from: tone.from,
        to: tone.to,
        ink: tone.ink,
        shape: "medal",
        glyph: <text x="20" y="22.5" fill="currentColor" style={NUMBER}>{count}</text>,
    };
}

const STYLES: Record<Exclude<MilestoneKind, "sessions">, IStyle> = {
    linked: {
        from: "#2dd4bf",
        to: "#0f766e",
        ink: "#ffffff",
        shape: "hexagon",
        glyph: (
            <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <rect x="11" y="16.5" width="10" height="7" rx="3.5" />
                <rect x="19" y="16.5" width="10" height="7" rx="3.5" />
            </g>
        ),
    },
    first: {
        from: "#4ade80",
        to: "#15803d",
        ink: "#ffffff",
        shape: "circle",
        glyph: <path fill="currentColor" d="M20 10 L22.6 17.4 L30 20 L22.6 22.6 L20 30 L17.4 22.6 L10 20 L17.4 17.4 Z" />,
    },
    difficulty: {
        from: "#c4b5fd",
        to: "#6d28d9",
        ink: "#ffffff",
        shape: "shield",
        glyph: (
            <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 21 L20 15.5 L26 21" />
                <path d="M14 26.5 L20 21 L26 26.5" />
            </g>
        ),
    },
    strength: {
        from: "#fca5a5",
        to: "#b91c1c",
        ink: "#ffffff",
        shape: "hexagon",
        glyph: (
            <g fill="currentColor">
                <rect x="12" y="18.5" width="16" height="3" rx="1.5" />
                <rect x="10" y="14.5" width="4" height="11" rx="1.5" />
                <rect x="26" y="14.5" width="4" height="11" rx="1.5" />
            </g>
        ),
    },
    speed: {
        from: "#7dd3fc",
        to: "#0369a1",
        ink: "#ffffff",
        shape: "circle",
        glyph: (
            <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 14 L19 20 L13 26" />
                <path d="M21 14 L27 20 L21 26" />
            </g>
        ),
    },
    easterEgg: {
        from: "#f9a8d4",
        to: "#a21caf",
        ink: "#ffffff",
        shape: "circle",
        glyph: (
            <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 10.5 C25 10.5 28 18 28 22.5 C28 27 24.5 30 20 30 C15.5 30 12 27 12 22.5 C12 18 15 10.5 20 10.5 Z" />
                <path d="M12.6 20.5 L15.5 22.5 L18 20.5 L20.5 22.5 L23 20.5 L25.5 22.5 L27.4 20.5" />
            </g>
        ),
    },
    range: {
        from: "#fdba74",
        to: "#c2410c",
        ink: "#ffffff",
        shape: "square",
        glyph: (
            <g fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                <path d="M11.5 26 A9 9 0 0 1 28.5 26" opacity="0.45" />
                <path d="M11.5 26 A9 9 0 0 1 25 17.5" />
                <circle cx="20" cy="26" r="1.6" fill="currentColor" stroke="none" />
            </g>
        ),
    },
};

function Shape({ shape, fill }: { shape: IStyle["shape"]; fill: string })
{
    switch (shape)
    {
        case "hexagon":
            return <path d="M20 3 L34.7 11.5 V28.5 L20 37 L5.3 28.5 V11.5 Z" fill={fill} />;
        case "circle":
            return <circle cx="20" cy="20" r="16.5" fill={fill} />;
        case "medal":
            return (
                <g>
                    <path d="M13 26 L9 38 L14 35.5 L17 39 L19.5 28 Z" fill="#334155" opacity="0.85" />
                    <path d="M27 26 L31 38 L26 35.5 L23 39 L20.5 28 Z" fill="#334155" opacity="0.85" />
                    <circle cx="20" cy="19" r="14" fill={fill} />
                    <circle cx="20" cy="19" r="11" fill="none" stroke="rgb(255 255 255 / 45%)" strokeWidth="1" />
                </g>
            );
        case "shield":
            return <path d="M20 3 L34 8.5 V19 C34 28 27.5 34 20 37 C12.5 34 6 28 6 19 V8.5 Z" fill={fill} />;
        default:
            return <rect x="4" y="4" width="32" height="32" rx="10" fill={fill} />;
    }
}

export default function MilestoneBadge({ kind, count, size = 32 }: IMilestone & { size?: number })
{
    const id = useId();
    const style = kind === "sessions" ? medal(count ?? 0) : STYLES[kind];
    const gradient = `badge-${id}`;
    return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" style={{ flex: "none", color: style.ink, overflow: "visible" }}>
            <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0.4" y2="1">
                    <stop offset="0" stopColor={style.from} />
                    <stop offset="1" stopColor={style.to} />
                </linearGradient>
            </defs>
            <Shape shape={style.shape} fill={`url(#${gradient})`} />
            <g transform={style.shape === "medal" ? "translate(0 -1)" : undefined}>{style.glyph}</g>
        </svg>
    );
}
