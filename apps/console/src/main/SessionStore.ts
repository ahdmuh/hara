import { randomUUID } from "node:crypto";
import type { MilestoneKind } from "@hara/badges/milestones";
import type { HandCalibration } from "@hara/input";
import type { ICipher } from "./LocalCipher";

export type Game = "rangeOfMotion" | "strength" | "speed";

type Value = string | number | null;

export interface IStatement
{
    run(...parameters: Value[]): unknown;
    all(...parameters: Value[]): unknown[];
    get(...parameters: Value[]): unknown;
}

export interface IDatabase
{
    exec(sql: string): void;
    prepare(sql: string): IStatement;
}

export interface ISession
{
    id: string;
    game: Game;
    startedAt: number;
    updatedAt: number;
    endedAt: number | null;
    score: number;
    fingers: number[];
}

export interface ISyncedSession
{
    id: string;
    updatedAt: number;
}

export interface ICalibrationRecord
{
    id: string;
    takenAt: number;
    fingers: HandCalibration;
}

export interface IMilestone
{
    id: string;
    kind: MilestoneKind;
    count?: number;
    achievedAt: number;
}

export interface IUnsynced
{
    sessions: ISession[];
    calibrations: ICalibrationRecord[];
    milestones: IMilestone[];
}

interface ISessionRow
{
    id: string;
    game: Game;
    startedAt: number;
    updatedAt: number;
    endedAt: number | null;
    score: number;
    fingers: string;
}

export const SCHEMA_VERSION = 5;

const SCHEMA = `DROP TABLE IF EXISTS sessions;
    DROP TABLE IF EXISTS calibrations;
    DROP TABLE IF EXISTS milestones;
    CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        game TEXT NOT NULL,
        startedAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL,
        endedAt INTEGER,
        score INTEGER NOT NULL DEFAULT 0,
        fingers TEXT NOT NULL DEFAULT '[]',
        syncedAt INTEGER
    );
    CREATE TABLE calibrations (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        takenAt INTEGER NOT NULL,
        fingers TEXT NOT NULL,
        syncedAt INTEGER
    );
    CREATE TABLE milestones (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        kind TEXT NOT NULL,
        count INTEGER,
        achievedAt INTEGER NOT NULL,
        syncedAt INTEGER
    );
    CREATE INDEX sessionsOwner ON sessions (owner, startedAt);
    CREATE INDEX calibrationsOwner ON calibrations (owner, takenAt);
    CREATE UNIQUE INDEX milestonesOwnerKind ON milestones (owner, kind, IFNULL(count, 0));`;

function toSession(row: ISessionRow, cipher: ICipher): ISession
{
    return {
        id: row.id,
        game: row.game,
        startedAt: row.startedAt,
        updatedAt: row.updatedAt,
        endedAt: row.endedAt,
        score: row.score,
        fingers: JSON.parse(cipher.open(row.fingers)) as number[],
    };
}

export class SessionStore
{
    constructor(
        private readonly database: IDatabase,
        private readonly cipher: ICipher,
        private readonly now: () => number = Date.now,
        private readonly newID: () => string = randomUUID,
    )
    {
        this.migrate();
    }

    private migrate(): void
    {
        const { user_version: version } = this.database.prepare("PRAGMA user_version").get() as { user_version: number };
        if (version !== SCHEMA_VERSION)
        {
            this.database.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = ${SCHEMA_VERSION}; COMMIT;`);
        }
    }

    startSession(owner: string, game: Game): string
    {
        const id = this.newID();
        const time = this.now();
        this.database.prepare("INSERT INTO sessions (id, owner, game, startedAt, updatedAt) VALUES (?, ?, ?, ?, ?)").run(id, this.cipher.tag(owner), game, time, time);
        return id;
    }

    checkpoint(id: string, score: number, fingers: number[]): void
    {
        this.database
            .prepare("UPDATE sessions SET score = ?, fingers = ?, updatedAt = ? WHERE id = ? AND endedAt IS NULL")
            .run(score, this.cipher.seal(JSON.stringify(fingers)), this.now(), id);
    }

    finishSession(id: string, score: number, fingers: number[]): void
    {
        const time = this.now();
        this.database
            .prepare("UPDATE sessions SET score = ?, fingers = ?, updatedAt = ?, endedAt = ? WHERE id = ? AND endedAt IS NULL")
            .run(score, this.cipher.seal(JSON.stringify(fingers)), time, time, id);
    }

    discardSession(id: string): void
    {
        this.database.prepare("DELETE FROM sessions WHERE id = ? AND endedAt IS NULL AND updatedAt = startedAt").run(id);
    }

    closeOpen(): number
    {
        this.database.prepare("DELETE FROM sessions WHERE endedAt IS NULL AND updatedAt = startedAt").run();
        const open = this.database.prepare("SELECT id FROM sessions WHERE endedAt IS NULL").all();
        this.database.prepare("UPDATE sessions SET endedAt = updatedAt WHERE endedAt IS NULL").run();
        return open.length;
    }

    saveCalibration(owner: string, fingers: HandCalibration): string
    {
        const id = this.newID();
        this.database
            .prepare("INSERT INTO calibrations (id, owner, takenAt, fingers) VALUES (?, ?, ?, ?)")
            .run(id, this.cipher.tag(owner), this.now(), this.cipher.seal(JSON.stringify(fingers)));
        return id;
    }

    latestCalibration(owner: string): ICalibrationRecord | null
    {
        const row = this.database.prepare("SELECT id, takenAt, fingers FROM calibrations WHERE owner = ? ORDER BY takenAt DESC LIMIT 1").get(this.cipher.tag(owner)) as
            | { id: string; takenAt: number; fingers: string }
            | undefined;
        return row ? { id: row.id, takenAt: row.takenAt, fingers: JSON.parse(this.cipher.open(row.fingers)) as HandCalibration } : null;
    }

    recordMilestone(owner: string, kind: MilestoneKind, count?: number): boolean
    {
        const existing = this.database.prepare("SELECT id FROM milestones WHERE owner = ? AND kind = ? AND count IS ?").get(this.cipher.tag(owner), kind, count ?? null);
        if (existing)
        {
            return false;
        }
        this.database.prepare("INSERT INTO milestones (id, owner, kind, count, achievedAt) VALUES (?, ?, ?, ?, ?)").run(this.newID(), this.cipher.tag(owner), kind, count ?? null, this.now());
        return true;
    }

    sessions(owner: string): ISession[]
    {
        const rows = this.database
            .prepare("SELECT id, game, startedAt, updatedAt, endedAt, score, fingers FROM sessions WHERE owner = ? ORDER BY startedAt DESC")
            .all(this.cipher.tag(owner)) as ISessionRow[];
        return rows.map(row => toSession(row, this.cipher));
    }

    unsynced(owner: string): IUnsynced
    {
        const sessions = this.database
            .prepare("SELECT id, game, startedAt, updatedAt, endedAt, score, fingers FROM sessions WHERE owner = ? AND (syncedAt IS NULL OR syncedAt < updatedAt) AND (endedAt IS NOT NULL OR updatedAt > startedAt)")
            .all(this.cipher.tag(owner)) as ISessionRow[];
        const calibrations = this.database.prepare("SELECT id, takenAt, fingers FROM calibrations WHERE owner = ? AND syncedAt IS NULL").all(this.cipher.tag(owner)) as {
            id: string;
            takenAt: number;
            fingers: string;
        }[];
        const milestones = this.database.prepare("SELECT id, kind, count, achievedAt FROM milestones WHERE owner = ? AND syncedAt IS NULL").all(this.cipher.tag(owner)) as {
            id: string;
            kind: MilestoneKind;
            count: number | null;
            achievedAt: number;
        }[];
        return {
            sessions: sessions.map(row => toSession(row, this.cipher)),
            calibrations: calibrations.map(row => ({
                id: row.id,
                takenAt: row.takenAt,
                fingers: JSON.parse(this.cipher.open(row.fingers)) as HandCalibration,
            })),
            milestones: milestones.map(row => ({ id: row.id, kind: row.kind, count: row.count ?? undefined, achievedAt: row.achievedAt })),
        };
    }

    markSessionsSynced(sessions: ISyncedSession[]): void
    {
        const statement = this.database.prepare("UPDATE sessions SET syncedAt = updatedAt WHERE id = ? AND updatedAt = ?");
        sessions.forEach(session => statement.run(session.id, session.updatedAt));
    }

    markSynced(table: "calibrations" | "milestones", ids: string[]): void
    {
        const statement = this.database.prepare(`UPDATE ${table} SET syncedAt = ? WHERE id = ?`);
        const time = this.now();
        ids.forEach(id => statement.run(time, id));
    }
}
