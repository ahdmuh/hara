import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { app, BrowserWindow, ipcMain, Menu } from "electron";
import { FINGERS, validateCalibration, type HandCalibration } from "@hara/input";
import { CHANNELS } from "../shared/IBridge";
import { DeviceConnection } from "./DeviceConnection";
import { lockDown, nativeMenu } from "./NativeShell";
import { SerialPortProvider } from "./SerialPortProvider";
import { localCipher } from "./LocalKey";
import { SCHEMA_VERSION, SessionStore, type Game } from "./SessionStore";

const device = new DeviceConnection(new SerialPortProvider(), {
    scanMilliseconds: 1000,
    handshakeMilliseconds: 2000,
    silenceMilliseconds: 1000,
    devicePath: process.env.HARA_DEVICE_PATH ?? null,
});

let database: DatabaseSync | null = null;
let sessions: SessionStore | null = null;

function versionOf(path: string): number
{
    const probe = new DatabaseSync(path, { readOnly: true });
    const { user_version: version } = probe.prepare("PRAGMA user_version").get() as { user_version: number };
    probe.close();
    return version;
}

function openSessions(): void
{
    const folder = app.getPath("userData");
    const path = join(folder, "hara.sqlite");
    const cipher = localCipher(folder, () => existsSync(path) && versionOf(path) === SCHEMA_VERSION, path);
    database = new DatabaseSync(path);
    database.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    sessions = new SessionStore(database, cipher);
    sessions.closeOpen();
}

function broadcast(channel: string, payload: unknown): void
{
    BrowserWindow.getAllWindows().forEach((window) =>
    {
        if (!window.isDestroyed() && !window.webContents.isLoading())
        {
            window.webContents.send(channel, payload);
        }
    });
}

function createWindow(): void
{
    const mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 960,
        minHeight: 600,
        show: false,
        title: "HARA",
        backgroundColor: "#fcfbf8",
        titleBarStyle: "hidden",
        trafficLightPosition: { x: 18, y: 18 },
        titleBarOverlay: process.platform === "darwin" ? false : { color: "#00000000", symbolColor: "#3b3b43", height: 40 },
        webPreferences: {
            preload: join(__dirname, "../preload/index.js"),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            devTools: !app.isPackaged,
            spellcheck: false,
        },
    });

    lockDown(mainWindow);
    mainWindow.on("closed", () => sessions?.closeOpen());

    mainWindow.once("ready-to-show", () => mainWindow.show());

    const devServerURL = process.env.ELECTRON_RENDERER_URL;
    if (devServerURL)
    {
        void mainWindow.loadURL(devServerURL);
    }
    else
    {
        void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
    }
}

ipcMain.handle(CHANNELS.version, () => app.getVersion());
ipcMain.handle(CHANNELS.deviceStatus, () => device.currentStatus);

function owner(value: unknown): string
{
    if (typeof value !== "string" || value.length === 0 || value.length > 254)
    {
        throw new Error("Invalid owner.");
    }
    return value;
}

ipcMain.handle(CHANNELS.saveCalibration, (_, account: unknown, fingers: HandCalibration) =>
{
    FINGERS.forEach(finger => validateCalibration(fingers[finger]));
    return sessions?.saveCalibration(owner(account), fingers) ?? "";
});
const GAMES: Game[] = ["rangeOfMotion", "strength", "speed"];

function identifier(value: unknown): string
{
    if (typeof value !== "string" || value.length === 0 || value.length > 64)
    {
        throw new Error("Invalid session.");
    }
    return value;
}

function result(score: unknown, fingers: unknown): [number, number[]]
{
    if (typeof score !== "number" || !Number.isFinite(score) || !Array.isArray(fingers) || !fingers.every(value => typeof value === "number" && Number.isFinite(value)))
    {
        throw new Error("Invalid result.");
    }
    return [Math.round(score), (fingers as number[]).slice(0, FINGERS.length)];
}

ipcMain.handle(CHANNELS.startSession, (_, account: unknown, game: unknown) =>
{
    if (!GAMES.includes(game as Game))
    {
        throw new Error("Invalid game.");
    }
    return sessions?.startSession(owner(account), game as Game) ?? "";
});
ipcMain.handle(CHANNELS.checkpoint, (_, id: unknown, score: unknown, fingers: unknown) =>
{
    sessions?.checkpoint(identifier(id), ...result(score, fingers));
});
ipcMain.handle(CHANNELS.finishSession, (_, id: unknown, score: unknown, fingers: unknown) =>
{
    sessions?.finishSession(identifier(id), ...result(score, fingers));
});
ipcMain.handle(CHANNELS.discardSession, (_, id: unknown) => sessions?.discardSession(identifier(id)));
ipcMain.handle(CHANNELS.markSessionsSynced, (_, entries: unknown) =>
{
    if (Array.isArray(entries) && entries.every(entry => typeof entry?.id === "string" && typeof entry?.updatedAt === "number"))
    {
        sessions?.markSessionsSynced(entries as { id: string; updatedAt: number }[]);
    }
});
ipcMain.handle(CHANNELS.latestCalibration, (_, account: unknown) => sessions?.latestCalibration(owner(account)) ?? null);
ipcMain.handle(CHANNELS.unsynced, (_, account: unknown) => sessions?.unsynced(owner(account)) ?? { sessions: [], calibrations: [], milestones: [] });
ipcMain.handle(CHANNELS.markSynced, (_, table: unknown, ids: unknown) =>
{
    if ((table === "calibrations" || table === "milestones") && Array.isArray(ids) && ids.every(id => typeof id === "string"))
    {
        sessions?.markSynced(table, ids);
    }
});
device.onStatus(status => broadcast(CHANNELS.deviceStatus, status));
device.onMessage(message => broadcast(CHANNELS.deviceMessage, message));

void app.whenReady().then(() =>
{
    Menu.setApplicationMenu(nativeMenu());
    openSessions();
    createWindow();
    device.start();
    app.on("activate", () =>
    {
        if (BrowserWindow.getAllWindows().length === 0)
        {
            createWindow();
        }
    });
});

app.on("window-all-closed", () =>
{
    if (process.platform !== "darwin")
    {
        app.quit();
    }
});

app.on("before-quit", () =>
{
    device.stop();
    sessions?.closeOpen();
    sessions = null;
    database?.close();
    database = null;
});
