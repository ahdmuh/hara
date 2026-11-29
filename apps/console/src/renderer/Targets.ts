import { createContext, useContext } from "react";
import type { GameID } from "./Games";

export interface ITargets
{
    rangeOfMotion: number;
    strength: number;
    speed: number;
}

const TARGETS_KEY = "hara.targets";

export const DEFAULT_TARGETS: ITargets = { rangeOfMotion: 70, strength: 60, speed: 80 };

const FIELDS: Record<GameID, keyof ITargets> = { range: "rangeOfMotion", strength: "strength", speed: "speed" };

export function storedTargets(): ITargets
{
    try
    {
        const value = JSON.parse(window.localStorage.getItem(TARGETS_KEY) ?? "null") as Partial<ITargets> | null;
        return value && Object.values(FIELDS).every(field => typeof value[field] === "number") ? value as ITargets : DEFAULT_TARGETS;
    }
    catch
    {
        return DEFAULT_TARGETS;
    }
}

export function rememberTargets(targets: ITargets): void
{
    window.localStorage.setItem(TARGETS_KEY, JSON.stringify(targets));
}

export function forgetTargets(): void
{
    window.localStorage.removeItem(TARGETS_KEY);
}

export const TargetsContext = createContext<ITargets>(DEFAULT_TARGETS);

export function useTarget(game: GameID): number
{
    return useContext(TargetsContext)[FIELDS[game]];
}
