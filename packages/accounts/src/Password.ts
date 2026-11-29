export interface IPasswordRule
{
    id: string;
    label: string;
    passes: (password: string, email: string) => boolean;
}

export const MINIMUM_LENGTH = 12;

export const PATIENT_MINIMUM_LENGTH = 8;

export const MAXIMUM_LENGTH = 128;

export const LEAKED_LABEL = "Not a known leaked password";

const RANGE_URL = "https://api.pwnedpasswords.com/range/";

export const PASSWORD_RULES: IPasswordRule[] = [
    {
        id: "length",
        label: `At least ${MINIMUM_LENGTH} characters`,
        passes: password => password.length >= MINIMUM_LENGTH,
    },
    {
        id: "personal",
        label: "Doesn't include your email",
        passes: (password, email) =>
        {
            const name = email.split("@")[0]?.toLowerCase() ?? "";
            return name.length < 3 || !password.toLowerCase().includes(name);
        },
    },
];

export function failedRules(password: string, email: string): IPasswordRule[]
{
    return PASSWORD_RULES.filter(rule => !rule.passes(password, email));
}

export async function timesLeaked(password: string): Promise<number | null>
{
    try
    {
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password)));
        const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
        const response = await fetch(`${RANGE_URL}${hash.slice(0, 5)}`, { headers: { "Add-Padding": "true" } });
        if (!response.ok)
        {
            return null;
        }
        const suffix = hash.slice(5);
        const match = (await response.text()).split("\n").map(line => line.trim().split(":")).find(([candidate]) => candidate === suffix);
        return match ? Number(match[1]) : 0;
    }
    catch
    {
        return null;
    }
}
