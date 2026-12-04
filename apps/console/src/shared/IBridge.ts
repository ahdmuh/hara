import type { IDeviceStatus } from "../main/DeviceConnection";
import type { HandCalibration } from "@hara/input";
import type { DeviceMessage } from "../main/Protocol";
import type { Game, ICalibrationRecord, ISyncedSession, IUnsynced } from "../main/SessionStore";

export const BRIDGE_KEY = "hara";

export const CHANNELS = {
    version: "app:version",
    deviceStatus: "device:status",
    deviceMessage: "device:message",
    saveCalibration: "store:saveCalibration",
    latestCalibration: "store:latestCalibration",
    startSession: "store:startSession",
    checkpoint: "store:checkpoint",
    finishSession: "store:finishSession",
    discardSession: "store:discardSession",
    unsynced: "store:unsynced",
    markSessionsSynced: "store:markSessionsSynced",
    markSynced: "store:markSynced",
} as const;

export type SyncTable = "calibrations" | "milestones";

export interface IBridge
{
    version(): Promise<string>;
    deviceStatus(): Promise<IDeviceStatus>;
    onDeviceStatus(listener: (status: IDeviceStatus) => void): () => void;
    onDeviceMessage(listener: (message: DeviceMessage) => void): () => void;
    saveCalibration(owner: string, fingers: HandCalibration): Promise<string>;
    latestCalibration(owner: string): Promise<ICalibrationRecord | null>;
    startSession(owner: string, game: Game): Promise<string>;
    checkpoint(id: string, score: number, fingers: number[]): Promise<void>;
    finishSession(id: string, score: number, fingers: number[]): Promise<void>;
    discardSession(id: string): Promise<void>;
    unsynced(owner: string): Promise<IUnsynced>;
    markSessionsSynced(sessions: ISyncedSession[]): Promise<void>;
    markSynced(table: SyncTable, ids: string[]): Promise<void>;
}
