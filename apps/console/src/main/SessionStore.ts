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
    endedAt: number | null;
    score: number;
    fingers: number[];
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
    started_at: number;
    ended_at: number | null;
    score: number;
    fingers: string;
}

type Migration = string | ((database: IDatabase, cipher: ICipher) => void);

function encryptExisting(database: IDatabase, cipher: ICipher): void
{
    for (const table of ["sessions", "calibrations"])
    {
        const rows = database.prepare(`SELECT id, owner, fingers FROM ${table}`).all() as { id: string; owner: string; fingers: string }[];
        const update = database.prepare(`UPDATE ${table} SET owner = ?, fingers = ? WHERE id = ?`);
        rows.forEach(row => update.run(cipher.tag(row.owner), cipher.seal(row.fingers), row.id));
    }
    const milestones = database.prepare("SELECT id, owner FROM milestones").all() as { id: string; owner: string }[];
    const update = database.prepare("UPDATE milestones SET owner = ? WHERE id = ?");
    milestones.forEach(row => update.run(cipher.tag(row.owner), row.id));
}

const MIGRATIONS: Migration[] = [
    `CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        game TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        ended_at INTEGER,
        score INTEGER NOT NULL DEFAULT 0,
        fingers TEXT NOT NULL DEFAULT '[]',
        synced_at INTEGER
    );
    CREATE INDEX sessions_started_at ON sessions (started_at);
    CREATE TABLE calibrations (
        id TEXT PRIMARY KEY,
        taken_at INTEGER NOT NULL,
        fingers TEXT NOT NULL,
        synced_at INTEGER
    );
    CREATE TABLE milestones (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL UNIQUE,
        achieved_at INTEGER NOT NULL,
        synced_at INTEGER
    );`,
    `ALTER TABLE sessions ADD COLUMN owner TEXT NOT NULL DEFAULT '';
    ALTER TABLE calibrations ADD COLUMN owner TEXT NOT NULL DEFAULT '';
    DROP TABLE milestones;
    CREATE TABLE milestones (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        kind TEXT NOT NULL,
        achieved_at INTEGER NOT NULL,
        synced_at INTEGER,
        UNIQUE (owner, kind)
    );
    CREATE INDEX sessions_owner ON sessions (owner, started_at);
    CREATE INDEX calibrations_owner ON calibrations (owner, taken_at);`,
    `DROP TABLE milestones;
    CREATE TABLE milestones (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        kind TEXT NOT NULL,
        count INTEGER,
        achieved_at INTEGER NOT NULL,
        synced_at INTEGER
    );
    CREATE UNIQUE INDEX milestones_owner_kind ON milestones (owner, kind, IFNULL(count, 0));`,
    encryptExisting,
];

export const ENCRYPTED_VERSION = MIGRATIONS.indexOf(encryptExisting) + 1;

function toSession(row: ISessionRow, cipher: ICipher): ISession
{
    return {
        id: row.id,
        game: row.game,
        startedAt: row.started_at,
        endedAt: row.ended_at,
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
        MIGRATIONS.slice(version).forEach((migration, index) =>
        {
            const next = `PRAGMA user_version = ${version + index + 1}; COMMIT;`;
            if (typeof migration === "string")
            {
                this.database.exec(`BEGIN; ${migration} ${next}`);
                return;
            }
            this.database.exec("BEGIN;");
            migration(this.database, this.cipher);
            this.database.exec(next);
        });
    }

    startSession(owner: string, game: Game): string
    {
        const id = this.newID();
        const time = this.now();
        this.database.prepare("INSERT INTO sessions (id, owner, game, started_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, this.cipher.tag(owner), game, time, time);
        return id;
    }

    checkpoint(id: string, score: number, fingers: number[]): void
    {
        this.database
            .prepare("UPDATE sessions SET score = ?, fingers = ?, updated_at = ? WHERE id = ? AND ended_at IS NULL")
            .run(score, this.cipher.seal(JSON.stringify(fingers)), this.now(), id);
    }

    finishSession(id: string, score: number, fingers: number[]): void
    {
        const time = this.now();
        this.database
            .prepare("UPDATE sessions SET score = ?, fingers = ?, updated_at = ?, ended_at = ? WHERE id = ? AND ended_at IS NULL")
            .run(score, this.cipher.seal(JSON.stringify(fingers)), time, time, id);
    }

    recoverInterrupted(): number
    {
        const open = this.database.prepare("SELECT id FROM sessions WHERE ended_at IS NULL").all();
        this.database.prepare("UPDATE sessions SET ended_at = updated_at WHERE ended_at IS NULL").run();
        return open.length;
    }

    saveCalibration(owner: string, fingers: HandCalibration): string
    {
        const id = this.newID();
        this.database
            .prepare("INSERT INTO calibrations (id, owner, taken_at, fingers) VALUES (?, ?, ?, ?)")
            .run(id, this.cipher.tag(owner), this.now(), this.cipher.seal(JSON.stringify(fingers)));
        return id;
    }

    latestCalibration(owner: string): ICalibrationRecord | null
    {
        const row = this.database.prepare("SELECT id, taken_at, fingers FROM calibrations WHERE owner = ? ORDER BY taken_at DESC LIMIT 1").get(this.cipher.tag(owner)) as
            | { id: string; taken_at: number; fingers: string }
            | undefined;
        return row ? { id: row.id, takenAt: row.taken_at, fingers: JSON.parse(this.cipher.open(row.fingers)) as HandCalibration } : null;
    }

    recordMilestone(owner: string, kind: MilestoneKind, count?: number): boolean
    {
        const existing = this.database.prepare("SELECT id FROM milestones WHERE owner = ? AND kind = ? AND count IS ?").get(this.cipher.tag(owner), kind, count ?? null);
        if (existing)
        {
            return false;
        }
        this.database.prepare("INSERT INTO milestones (id, owner, kind, count, achieved_at) VALUES (?, ?, ?, ?, ?)").run(this.newID(), this.cipher.tag(owner), kind, count ?? null, this.now());
        return true;
    }

    sessions(owner: string): ISession[]
    {
        const rows = this.database
            .prepare("SELECT id, game, started_at, ended_at, score, fingers FROM sessions WHERE owner = ? ORDER BY started_at DESC")
            .all(this.cipher.tag(owner)) as ISessionRow[];
        return rows.map(row => toSession(row, this.cipher));
    }

    unsynced(owner: string): IUnsynced
    {
        const sessions = this.database
            .prepare("SELECT id, game, started_at, ended_at, score, fingers FROM sessions WHERE owner = ? AND synced_at IS NULL AND ended_at IS NOT NULL")
            .all(this.cipher.tag(owner)) as ISessionRow[];
        const calibrations = this.database.prepare("SELECT id, taken_at, fingers FROM calibrations WHERE owner = ? AND synced_at IS NULL").all(this.cipher.tag(owner)) as {
            id: string;
            taken_at: number;
            fingers: string;
        }[];
        const milestones = this.database.prepare("SELECT id, kind, count, achieved_at FROM milestones WHERE owner = ? AND synced_at IS NULL").all(this.cipher.tag(owner)) as {
            id: string;
            kind: MilestoneKind;
            count: number | null;
            achieved_at: number;
        }[];
        return {
            sessions: sessions.map(row => toSession(row, this.cipher)),
            calibrations: calibrations.map(row => ({
                id: row.id,
                takenAt: row.taken_at,
                fingers: JSON.parse(this.cipher.open(row.fingers)) as HandCalibration,
            })),
            milestones: milestones.map(row => ({ id: row.id, kind: row.kind, count: row.count ?? undefined, achievedAt: row.achieved_at })),
        };
    }

    markSynced(table: "sessions" | "calibrations" | "milestones", ids: string[]): void
    {
        const statement = this.database.prepare(`UPDATE ${table} SET synced_at = ? WHERE id = ?`);
        const time = this.now();
        ids.forEach(id => statement.run(time, id));
    }
}
