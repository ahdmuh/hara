import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const PREFIX = "v1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface ICipher
{
    seal(text: string): string;
    open(text: string): string;
    tag(value: string): string;
}

function derive(key: Buffer, purpose: string): Buffer
{
    return createHmac("sha256", key).update(purpose).digest();
}

export class LocalCipher implements ICipher
{
    private readonly encryption: Buffer;
    private readonly lookup: Buffer;

    constructor(key: Buffer)
    {
        this.encryption = derive(key, "hara.local.encryption");
        this.lookup = derive(key, "hara.local.lookup");
    }

    static newKey(): Buffer
    {
        return randomBytes(32);
    }

    seal(text: string): string
    {
        const iv = randomBytes(IV_BYTES);
        const cipher = createCipheriv("aes-256-gcm", this.encryption, iv);
        const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
        return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
    }

    open(text: string): string
    {
        if (!text.startsWith(PREFIX))
        {
            return text;
        }
        const bytes = Buffer.from(text.slice(PREFIX.length), "base64");
        const decipher = createDecipheriv("aes-256-gcm", this.encryption, bytes.subarray(0, IV_BYTES));
        decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
        return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
    }

    tag(value: string): string
    {
        return createHmac("sha256", this.lookup).update(value).digest("hex");
    }
}
