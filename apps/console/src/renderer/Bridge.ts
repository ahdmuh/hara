import { BRIDGE_KEY, type IBridge } from "../shared/IBridge";

const OFFLINE: IBridge = {
    version: async () => "",
    deviceStatus: async () => ({ connected: false, firmware: null }),
    onDeviceStatus: () => () => undefined,
    onDeviceMessage: () => () => undefined,
    saveCalibration: async () => "",
    latestCalibration: async () => null,
    startSession: async () => "",
    checkpoint: async () => undefined,
    finishSession: async () => undefined,
    discardSession: async () => undefined,
    unsynced: async () => ({ sessions: [], calibrations: [], milestones: [] }),
    markSessionsSynced: async () => undefined,
    markSynced: async () => undefined,
};

export const bridge = (window as unknown as Partial<Record<typeof BRIDGE_KEY, IBridge>>)[BRIDGE_KEY] ?? OFFLINE;
