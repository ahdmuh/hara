import { useEffect, useMemo, useRef } from "react";
import type { Game } from "../main/SessionStore";
import { bridge } from "./Bridge";
import type { GameID } from "./Games";
import { requestSync } from "./Sync";

const STORED: Record<GameID, Game> = { range: "rangeOfMotion", strength: "strength", speed: "speed" };

interface IResult
{
    score: number;
    fingers: number[];
}

interface IOpenSession
{
    id: Promise<string>;
    result: IResult | null;
    ended: boolean;
}

export interface IGameSession
{
    checkpoint: (score: number, fingers: number[]) => void;
    finish: (score: number, fingers: number[]) => void;
}

function close(session: IOpenSession, result: IResult | null): void
{
    session.ended = true;
    void session.id
        .then(id => (result ? bridge.finishSession(id, result.score, result.fingers) : bridge.discardSession(id)))
        .then(requestSync)
        .catch(() => undefined);
}

export function useGameSession(owner: string | null, game: GameID): IGameSession
{
    const current = useRef<IOpenSession | null>(null);

    useEffect(() =>
    {
        if (!owner)
        {
            return;
        }
        const session: IOpenSession = { id: bridge.startSession(owner, STORED[game]), result: null, ended: false };
        current.current = session;
        return () =>
        {
            current.current = null;
            if (!session.ended)
            {
                close(session, session.result);
            }
        };
    }, [owner, game]);

    return useMemo(() => ({
        checkpoint: (score, fingers) =>
        {
            const session = current.current;
            if (!session || session.ended)
            {
                return;
            }
            session.result = { score, fingers };
            void session.id
                .then(id => bridge.checkpoint(id, score, fingers))
                .then(requestSync)
                .catch(() => undefined);
        },
        finish: (score, fingers) =>
        {
            const session = current.current;
            if (session && !session.ended)
            {
                close(session, { score, fingers });
            }
        },
    }), []);
}
