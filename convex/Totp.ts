const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DIGITS = 6;

export const STEP_MILLISECONDS = 30_000;

export function toBase32(bytes: Uint8Array): string
{
    let bits = 0;
    let buffer = 0;
    let output = "";
    for (const byte of bytes)
    {
        buffer = (buffer << 8) | byte;
        bits += 8;
        while (bits >= 5)
        {
            output += ALPHABET[(buffer >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    return bits > 0 ? output + ALPHABET[(buffer << (5 - bits)) & 31] : output;
}

export function fromBase32(text: string): Uint8Array<ArrayBuffer>
{
    const bytes: number[] = [];
    let bits = 0;
    let buffer = 0;
    for (const character of text.toUpperCase().replace(/=+$/, ""))
    {
        const value = ALPHABET.indexOf(character);
        if (value < 0)
        {
            throw new RangeError("Invalid base32 secret.");
        }
        buffer = (buffer << 5) | value;
        bits += 5;
        if (bits >= 8)
        {
            bytes.push((buffer >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return new Uint8Array(bytes);
}

export async function codeAt(secret: string, step: number): Promise<string>
{
    const key = await crypto.subtle.importKey("raw", fromBase32(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter.buffer));
    const offset = (mac[mac.length - 1] ?? 0) & 15;
    const value = (((mac[offset] ?? 0) & 127) << 24) | ((mac[offset + 1] ?? 0) << 16) | ((mac[offset + 2] ?? 0) << 8) | (mac[offset + 3] ?? 0);
    return (value % 10 ** DIGITS).toString().padStart(DIGITS, "0");
}

export async function matchingStep(secret: string, code: string, now: number, after: number): Promise<number | null>
{
    const current = Math.floor(now / STEP_MILLISECONDS);
    for (const step of [current - 1, current, current + 1])
    {
        if (step > after && (await codeAt(secret, step)) === code)
        {
            return step;
        }
    }
    return null;
}
