import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { BRIDGE_KEY, CHANNELS, type IBridge } from "../shared/IBridge";

function subscribe<TPayload>(channel: string, listener: (payload: TPayload) => void): () => void
{
    const handler = (_: IpcRendererEvent, payload: TPayload) => listener(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
}

const bridge: IBridge = {
    version: () => ipcRenderer.invoke(CHANNELS.version),
    deviceStatus: () => ipcRenderer.invoke(CHANNELS.deviceStatus),
    onDeviceStatus: listener => subscribe(CHANNELS.deviceStatus, listener),
    onDeviceMessage: listener => subscribe(CHANNELS.deviceMessage, listener),
    saveCalibration: (owner, fingers) => ipcRenderer.invoke(CHANNELS.saveCalibration, owner, fingers),
    latestCalibration: owner => ipcRenderer.invoke(CHANNELS.latestCalibration, owner),
    startSession: (owner, game) => ipcRenderer.invoke(CHANNELS.startSession, owner, game),
    checkpoint: (id, score, fingers) => ipcRenderer.invoke(CHANNELS.checkpoint, id, score, fingers),
    finishSession: (id, score, fingers) => ipcRenderer.invoke(CHANNELS.finishSession, id, score, fingers),
    discardSession: id => ipcRenderer.invoke(CHANNELS.discardSession, id),
    unsynced: owner => ipcRenderer.invoke(CHANNELS.unsynced, owner),
    markSessionsSynced: sessions => ipcRenderer.invoke(CHANNELS.markSessionsSynced, sessions),
    markSynced: (table, ids) => ipcRenderer.invoke(CHANNELS.markSynced, table, ids),
};

contextBridge.exposeInMainWorld(BRIDGE_KEY, bridge);
