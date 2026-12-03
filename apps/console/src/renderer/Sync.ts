import { useConvexAuth, useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "../../../../convex/_generated/api";
import { bridge } from "./Bridge";

const BATCH = 100;
const SAVE_EVENT = "hara:save";

export function requestSync(): void
{
    window.dispatchEvent(new Event(SAVE_EVENT));
}

export function useSync(owner: string | null): void
{
    const { isAuthenticated } = useConvexAuth();
    const upload = useMutation(api.Sync.upload);

    useEffect(() =>
    {
        if (!owner || !isAuthenticated)
        {
            return;
        }
        let running = false;
        let again = false;
        const run = async () =>
        {
            if (running)
            {
                again = true;
                return;
            }
            if (!navigator.onLine)
            {
                return;
            }
            running = true;
            try
            {
                const pending = await bridge.unsynced(owner);
                const sessions = pending.sessions.slice(0, BATCH);
                const calibrations = pending.calibrations.slice(0, BATCH);
                const milestones = pending.milestones.slice(0, BATCH);
                if (!sessions.length && !calibrations.length && !milestones.length)
                {
                    return;
                }
                const accepted = await upload({
                    sessions: sessions.map(session => ({
                        localID: session.id,
                        game: session.game,
                        startedAt: session.startedAt,
                        endedAt: session.endedAt ?? session.updatedAt,
                        score: session.score,
                        fingers: session.fingers,
                    })),
                    calibrations: calibrations.map(calibration => ({
                        localID: calibration.id,
                        takenAt: calibration.takenAt,
                        fingers: calibration.fingers,
                    })),
                    milestones: milestones.map(({ id, ...milestone }) => ({ localID: id, ...milestone })),
                });
                await Promise.all([
                    bridge.markSessionsSynced(sessions.filter(session => accepted.sessions.includes(session.id))
                        .map(({ id, updatedAt }) => ({ id, updatedAt }))),
                    bridge.markSynced("calibrations", accepted.calibrations),
                    bridge.markSynced("milestones", accepted.milestones),
                ]);
            }
            catch
            {
                return;
            }
            finally
            {
                running = false;
                if (again)
                {
                    again = false;
                    void run();
                }
            }
        };
        void run();
        const trigger = () => void run();
        window.addEventListener("online", trigger);
        window.addEventListener(SAVE_EVENT, trigger);
        return () =>
        {
            window.removeEventListener("online", trigger);
            window.removeEventListener(SAVE_EVENT, trigger);
        };
    }, [owner, isAuthenticated, upload]);
}
