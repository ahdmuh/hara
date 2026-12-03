import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { FINGERS, type HandCalibration } from "@hara/input";
import { LocalCipher } from "./LocalCipher";
import { SessionStore, type IDatabase } from "./SessionStore";

const FINGER = { open: 100, relaxed: 300, fist: 900, forceZero: 20, forceMaximum: 220 };
const CALIBRATION = Object.fromEntries(FINGERS.map(finger => [finger, FINGER])) as HandCalibration;

let database: Database;
let time: number;
const cipher = new LocalCipher(LocalCipher.newKey());

function open(): SessionStore
{
    return new SessionStore(database as unknown as IDatabase, cipher, () => time);
}

beforeEach(() =>
{
    database = new Database(":memory:");
    time = 1_000;
});

const OWNER = "avery@example.com";

test("gives every session its own id and keeps the final result", () =>
{
    const store = open();
    const first = store.startSession(OWNER, "speed");
    const second = store.startSession(OWNER, "strength");
    time = 61_000;
    store.finishSession(first, 1200, [1, 2, 3, 4, 5]);

    expect(first).not.toBe(second);
    expect(store.sessions(OWNER).find(session => session.id === first)).toEqual({
        id: first,
        game: "speed",
        startedAt: 1_000,
        updatedAt: 61_000,
        endedAt: 61_000,
        score: 1200,
        fingers: [1, 2, 3, 4, 5],
    });
});

test("ends a session interrupted mid-play at its last checkpoint and drops one never played", () =>
{
    const store = open();
    const id = store.startSession(OWNER, "rangeOfMotion");
    time = 30_000;
    store.checkpoint(id, 400, [10, 20, 30, 40, 50]);
    time = 90_000;

    store.startSession(OWNER, "speed");

    const restarted = open();

    expect(restarted.closeOpen()).toBe(1);
    expect(restarted.sessions(OWNER)).toHaveLength(1);
    expect(restarted.sessions(OWNER)[0]).toMatchObject({ id, endedAt: 30_000, score: 400, fingers: [10, 20, 30, 40, 50] });
});

test("records each milestone and session tier once and keeps the latest calibration", () =>
{
    const store = open();
    store.saveCalibration(OWNER, CALIBRATION);
    time = 2_000;
    const latest = store.saveCalibration(OWNER, { ...CALIBRATION, thumb: { ...CALIBRATION.thumb, fist: 800 } });

    expect(store.recordMilestone(OWNER, "first")).toBe(true);
    expect(store.recordMilestone(OWNER, "first")).toBe(false);
    expect(store.recordMilestone(OWNER, "sessions", 10)).toBe(true);
    expect(store.recordMilestone(OWNER, "sessions", 25)).toBe(true);
    expect(store.recordMilestone(OWNER, "sessions", 10)).toBe(false);
    expect(store.latestCalibration(OWNER)?.id).toBe(latest);
});

test("offers only finished, unsent records for sync", () =>
{
    const store = open();
    const done = store.startSession(OWNER, "speed");
    store.finishSession(done, 10, []);
    store.startSession(OWNER, "speed");
    store.recordMilestone(OWNER, "first");
    store.markSessionsSynced([{ id: done, updatedAt: 1_000 }]);

    const pending = store.unsynced(OWNER);

    expect(pending.sessions).toEqual([]);
    expect(pending.milestones.map(milestone => milestone.kind)).toEqual(["first"]);
});

test("keeps each person's records apart on a shared console", () =>
{
    const store = open();
    const mine = store.startSession(OWNER, "speed");
    store.finishSession(mine, 100, [1, 2, 3, 4, 5]);
    store.startSession("someone@example.com", "speed");
    store.recordMilestone("someone@example.com", "first");

    expect(store.sessions("someone@example.com").map(session => session.id)).not.toContain(mine);
    expect(store.unsynced("someone@example.com").sessions).toHaveLength(0);
    expect(store.recordMilestone(OWNER, "first")).toBe(true);
    expect(store.latestCalibration("someone@example.com")).toBeNull();
});

test("keeps finger readings encrypted and never stores the email on disk", () =>
{
    const store = open();
    const id = store.startSession(OWNER, "speed");
    store.finishSession(id, 10, [41, 42, 43, 44, 45]);
    store.saveCalibration(OWNER, CALIBRATION);
    store.recordMilestone(OWNER, "first");

    const raw = JSON.stringify(["sessions", "calibrations", "milestones"].map(table => database.query(`SELECT * FROM ${table}`).all()));

    expect(raw).not.toContain(OWNER);
    expect(raw).not.toContain("41,42,43");
    expect(raw).not.toContain("forceMaximum");
    expect(store.sessions(OWNER)[0]?.fingers).toEqual([41, 42, 43, 44, 45]);
});

test("starts fresh when it finds an older local database", () =>
{
    database.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at INTEGER); INSERT INTO sessions VALUES ('old', 1); PRAGMA user_version = 3;`);

    const store = open();

    expect(store.sessions(OWNER)).toEqual([]);
    expect(store.startSession(OWNER, "speed")).toBeString();
});

test("offers a session for sync at each checkpoint and again when it ends", () =>
{
    const store = open();
    const id = store.startSession(OWNER, "strength");
    time = 5_000;
    store.checkpoint(id, 50, [1, 1, 1, 1, 1]);
    const first = store.unsynced(OWNER).sessions;
    store.markSessionsSynced(first.map(({ id, updatedAt }) => ({ id, updatedAt })));

    expect(first).toMatchObject([{ id, updatedAt: 5_000, endedAt: null, score: 50 }]);
    expect(store.unsynced(OWNER).sessions).toEqual([]);

    time = 9_000;
    store.finishSession(id, 80, [2, 2, 2, 2, 2]);

    expect(store.unsynced(OWNER).sessions).toMatchObject([{ id, endedAt: 9_000, score: 80 }]);
});

test("keeps a newer checkpoint pending when an older upload is confirmed", () =>
{
    const store = open();
    const id = store.startSession(OWNER, "speed");
    time = 2_000;
    store.checkpoint(id, 10, []);
    const sent = store.unsynced(OWNER).sessions.map(({ id, updatedAt }) => ({ id, updatedAt }));
    time = 3_000;
    store.checkpoint(id, 20, []);
    store.markSessionsSynced(sent);

    expect(store.unsynced(OWNER).sessions).toMatchObject([{ id, score: 20 }]);
});

test("discards a session left without progress but keeps one with a checkpoint", () =>
{
    const store = open();
    const empty = store.startSession(OWNER, "speed");
    const played = store.startSession(OWNER, "speed");
    time = 4_000;
    store.checkpoint(played, 30, []);
    store.discardSession(empty);
    store.discardSession(played);

    expect(store.sessions(OWNER).map(session => session.id)).toEqual([played]);
});
