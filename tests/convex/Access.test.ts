import { beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("@convex-dev/auth/server", () => ({
    getAuthUserId: async (context: { auth: { getUserIdentity: () => Promise<{ subject: string } | null> } }) =>
        (await context.auth.getUserIdentity())?.subject ?? null,
}));

const { convexTest } = await import("convex-test");
const { api, internal } = await import("../../convex/_generated/api.js");
const { default: schema } = await import("../../convex/schema");

const modules = {
    "../../convex/_generated/api.js": () => import("../../convex/_generated/api.js"),
    "../../convex/_generated/server.js": () => import("../../convex/_generated/server.js"),
    "../../convex/Clinician.ts": () => import("../../convex/Clinician"),
    "../../convex/Admin.ts": () => import("../../convex/Admin"),
    "../../convex/Patients.ts": () => import("../../convex/Patients"),
};

type Role = "clinician" | "maintainer" | "patient";

let world: ReturnType<typeof convexTest>;

async function user(role: Role, passwordChangeRequired = false): Promise<string>
{
    return await world.run(async (context) =>
    {
        const userID = await context.db.insert("users", { name: role, email: `${role}${Math.random()}@clinic.example`, role, passwordChangeRequired });
        await context.db.insert("verifiedSessions", { sessionID: userID, userID, verifiedAt: Date.now() });
        return userID;
    });
}

async function patientOf(clinicianID: string): Promise<string>
{
    return await world.run(async (context) =>
    {
        const userID = await context.db.insert("users", { name: "Patient", role: "patient", passwordChangeRequired: false });
        return await context.db.insert("patients", { userID, clinicianID: clinicianID as never, birthday: "1960-01-01" });
    });
}

function as(userID: string)
{
    return world.withIdentity({ subject: userID });
}

beforeEach(() =>
{
    world = convexTest(schema, modules);
});

describe("patient data", () =>
{
    test("a clinician sees only their own linked patients", async () =>
    {
        const mine = await user("clinician");
        const other = await user("clinician");
        const myPatient = await patientOf(mine);
        const otherPatient = await patientOf(other);

        const list = await as(mine).query(api.Clinician.patients, {});

        expect(list?.map(patient => patient.id)).toEqual([myPatient as never]);
        expect(await as(mine).query(api.Clinician.patient, { patientID: otherPatient })).toBeNull();
    });

    test("signed-out callers, admins and clinicians who still need a new password get nothing", async () =>
    {
        const clinician = await user("clinician");
        const patient = await patientOf(clinician);
        const admin = await user("maintainer");
        const pending = await user("clinician", true);

        expect(await world.query(api.Clinician.patients, {})).toBeNull();
        expect(await as(admin).query(api.Clinician.patient, { patientID: patient })).toBeNull();
        expect(await as(pending).query(api.Clinician.patients, {})).toBeNull();
    });

    test("a clinician cannot change an unlinked patient's targets", async () =>
    {
        const mine = await user("clinician");
        const otherPatient = await patientOf(await user("clinician"));

        await expect(as(mine).mutation(api.Clinician.setTargets, {
            patientID: otherPatient as never,
            targets: { rangeOfMotion: 50, strength: 50, speed: 50 },
        })).rejects.toThrow();
    });
});

describe("access log", () =>
{
    test("viewing and changing a patient is recorded against the clinician", async () =>
    {
        const clinician = await user("clinician");
        const patient = await patientOf(clinician);

        await as(clinician).mutation(api.Clinician.viewPatient, { patientID: patient });
        const targets = { rangeOfMotion: 60, strength: 60, speed: 60 };
        await as(clinician).mutation(api.Clinician.setTargets, { patientID: patient as never, targets });

        const entries = await world.run(async context => await context.db.query("accessLogs").collect());
        expect(entries.map(entry => [entry.actorID, entry.action, entry.patientID])).toEqual([
            [clinician, "viewPatient", patient],
            [clinician, "updateTargets", patient],
        ]);
    });

    test("a clinician cannot log a view of someone else's patient", async () =>
    {
        const mine = await user("clinician");
        const otherPatient = await patientOf(await user("clinician"));

        await expect(as(mine).mutation(api.Clinician.viewPatient, { patientID: otherPatient })).rejects.toThrow();
        expect(await world.run(async context => await context.db.query("accessLogs").collect())).toEqual([]);
    });
});

describe("clinician access log", () =>
{
    test("a clinician sees entries about their own patients and their own actions only", async () =>
    {
        const clinician = await user("clinician");
        const other = await user("clinician");
        const mine = await patientOf(clinician);
        const theirs = await patientOf(other);
        await as(clinician).mutation(api.Clinician.viewPatient, { patientID: mine });
        await as(other).mutation(api.Clinician.viewPatient, { patientID: theirs });
        await as(clinician).mutation(api.Clinician.createPin, {});

        expect((await as(clinician).query(api.Clinician.accessLog, {}))?.map(entry => entry.action).sort()).toEqual(["createCode", "viewPatient"]);
        expect((await as(other).query(api.Clinician.accessLog, {}))?.map(entry => entry.action)).toEqual(["viewPatient"]);
    });
});

describe("link pins", () =>
{
    test("a clinician cannot revoke another clinician's pin", async () =>
    {
        const owner = await user("clinician");
        const intruder = await user("clinician");
        const pin = await as(owner).mutation(api.Clinician.createPin, {});

        await expect(as(intruder).mutation(api.Clinician.revokePin, { code: pin.code })).rejects.toThrow();
        expect(await as(intruder).query(api.Clinician.pins, {})).toEqual([]);
        expect(await as(owner).query(api.Clinician.pins, {})).toHaveLength(1);
    });
});

describe("admin data", () =>
{
    test("only an admin can list clinicians", async () =>
    {
        const admin = await user("maintainer");
        const clinician = await user("clinician");

        expect(await as(admin).query(api.Admin.clinicians, {})).toHaveLength(1);
        expect(await as(clinician).query(api.Admin.clinicians, {})).toBeNull();
    });

    test("admins cannot reach patient data or the access log", async () =>
    {
        const admin = await user("maintainer");
        const clinician = await user("clinician");
        await patientOf(clinician);

        expect(await as(admin).query(api.Clinician.patients, {})).toBeNull();
        expect(await as(admin).query(api.Clinician.accessLog, {})).toBeNull();
    });

    test("patient deletion is a maintenance command that only removes patients", async () =>
    {
        const clinician = await user("clinician");
        const email = await world.run(async context => (await context.db.get(clinician as never) as { email: string }).email);

        expect(await world.mutation(internal.Patients.deleteByEmail, { email })).toBe(false);
        expect(await world.mutation(internal.Patients.deleteByEmail, { email: "nobody@example.com" })).toBe(false);
        expect(await world.run(async context => await context.db.get(clinician as never))).not.toBeNull();
    });
});
