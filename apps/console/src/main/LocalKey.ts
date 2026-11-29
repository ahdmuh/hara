import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { safeStorage } from "electron";
import { LocalCipher } from "./LocalCipher";

const KEY_FILE = "hara.key";
const PROTECTED = "s:";
const PLAIN = "p:";

function readKey(path: string): Buffer | null
{
    try
    {
        const stored = readFileSync(path, "utf8");
        const encoded = stored.startsWith(PROTECTED)
            ? safeStorage.decryptString(Buffer.from(stored.slice(PROTECTED.length), "base64"))
            : stored.startsWith(PLAIN) ? stored.slice(PLAIN.length) : "";
        const key = Buffer.from(encoded, "base64");
        return key.length === 32 ? key : null;
    }
    catch
    {
        return null;
    }
}

function writeKey(path: string, key: Buffer): void
{
    const encoded = key.toString("base64");
    const stored = safeStorage.isEncryptionAvailable()
        ? PROTECTED + safeStorage.encryptString(encoded).toString("base64")
        : PLAIN + encoded;
    writeFileSync(path, stored, { mode: 0o600 });
}

export function setAside(database: string): void
{
    const moved = database.replace(/\.sqlite$/, `.unreadable-${Date.now()}.sqlite`);
    for (const suffix of ["", "-wal", "-shm"])
    {
        if (existsSync(database + suffix))
        {
            renameSync(database + suffix, moved + suffix);
        }
    }
}

export function localCipher(folder: string, encrypted: () => boolean, database: string): LocalCipher
{
    const path = join(folder, KEY_FILE);
    const existing = existsSync(path) ? readKey(path) : null;
    if (existing)
    {
        return new LocalCipher(existing);
    }
    if (encrypted())
    {
        setAside(database);
    }
    const key = LocalCipher.newKey();
    writeKey(path, key);
    return new LocalCipher(key);
}
