import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useMemo, useState, type FormEvent } from "react";
import { api } from "../../../../convex/_generated/api";
import Avatar from "../ui/Avatar";
import AutoHeight from "../ui/AutoHeight";
import Button from "../ui/Button";
import Dialog from "../ui/Dialog";
import Field from "../ui/Field";
import { Delete, Search, User } from "../ui/Icons";
import { EASE, LIST_LAYOUT, LIST_ROW } from "../ui/Motion";
import { useToast } from "../ui/Toast";
import styles from "./Admin.module.css";
import { fullDate, relative } from "./Format";

type IPatient = NonNullable<FunctionReturnType<typeof api.Admin.patients>>[number];

const FAILURES: Record<string, [string, string]> = {
    MISMATCH: ["Name Does Not Match", "Type the patient's full name exactly as shown."],
    NOT_FOUND: ["Patient Not Found", "They may already have been deleted."],
    FORBIDDEN: ["Not Allowed", "Sign in again and retry."],
};

const EMPTY_TRANSITION = { duration: 0.4, ease: EASE };

const NONE_SHOWN = { opacity: 1, transition: { duration: 0.24, ease: EASE } };

export default function AdminPatients()
{
    const toast = useToast();
    const data = useQuery(api.Admin.patients);
    const patients = useMemo(() => data ?? [], [data]);
    const deletePatient = useMutation(api.Admin.deletePatient);
    const [query, setQuery] = useState("");
    const deferred = useDeferredValue(query);
    const [pending, setPending] = useState<IPatient | null>(null);
    const [confirmation, setConfirmation] = useState("");
    const [invalid, setInvalid] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);

    const visible = useMemo(() =>
    {
        const needle = deferred.trim().toLowerCase();
        return patients.filter(patient => !needle || `${patient.name} ${patient.email}`.toLowerCase().includes(needle));
    }, [patients, deferred]);

    function close(): void
    {
        setPending(null);
        setConfirmation("");
        setInvalid(false);
    }

    async function confirm(event: FormEvent): Promise<void>
    {
        event.preventDefault();
        if (!pending || busy)
        {
            return;
        }
        setBusy(true);
        try
        {
            const result = await deletePatient({ userID: pending.id, confirmation });
            if (result.status === "complete")
            {
                toast.success("Patient Deleted", <em>{pending.name}</em>);
                close();
            }
            else
            {
                const [title, message] = FAILURES[result.error] ?? ["Something Went Wrong", "Try again in a moment."];
                toast.error(title, message);
                setInvalid(result.error === "MISMATCH");
                setAttempt(value => value + 1);
            }
        }
        catch
        {
            toast.error("Something Went Wrong", "Try again in a moment.");
        }
        setBusy(false);
    }

    return (
        <div className={styles.admin}>
            <div className={styles.head}>
                <h1>
                    Patients
                    {patients.length > 0 && <span className={styles.count}>{patients.length}</span>}
                </h1>
                <div className={styles.tools}>
                    <label className={styles.search}>
                        <Search />
                        <input type="search" placeholder="Search patients" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search Patients" />
                    </label>
                </div>
            </div>
            {patients.length > 0 && (
                <AutoHeight className={styles.card}>
                    <ul className={styles.list}>
                        <AnimatePresence mode="popLayout">
                            {visible.map((patient, index) => (
                                <motion.li
                                    key={patient.id}
                                    layout="position"
                                    className={styles.row}
                                    variants={LIST_ROW}
                                    custom={index}
                                    initial="hidden"
                                    animate="shown"
                                    exit="gone"
                                    transition={LIST_LAYOUT}
                                >
                                    <span className={styles.person}>
                                        <Avatar name={patient.name} size={40} />
                                        <span>
                                            <strong>{patient.name}</strong>
                                            <small>{patient.email}</small>
                                        </span>
                                    </span>
                                    <span className={styles.meta}>
                                        <small>Clinician</small>
                                        {patient.clinician ?? "Not Linked"}
                                    </span>
                                    <span className={styles.meta}>
                                        <small>Sessions</small>
                                        {patient.sessionCount}
                                    </span>
                                    <span className={styles.meta}>
                                        <small>Last Session</small>
                                        {patient.lastSessionAt === undefined ? "Not Yet" : relative(patient.lastSessionAt)}
                                    </span>
                                    <Button variant="ghost" size="small" icon={<Delete />} onClick={() => setPending(patient)}>
                                        Delete Patient
                                    </Button>
                                </motion.li>
                            ))}
                            {visible.length === 0 && (
                                <motion.li key="none" className={styles.none} initial={{ opacity: 0 }} animate={NONE_SHOWN}>
                                    No patients match your search.
                                </motion.li>
                            )}
                        </AnimatePresence>
                    </ul>
                </AutoHeight>
            )}
            {data !== undefined && patients.length === 0 && (
                <motion.div className={styles.empty} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={EMPTY_TRANSITION}>
                    <strong>No Patients Yet</strong>
                    <p>Patients appear here once they create an account in the console.</p>
                </motion.div>
            )}
            <Dialog open={pending !== null} title="Delete Patient" onClose={close}>
                <form className={styles.form} onSubmit={event => void confirm(event)} noValidate>
                    <p className={styles.note}>
                        This permanently deletes
                        {" "}
                        <strong>{pending?.name}</strong>
                        {pending ? `, joined ${fullDate(pending.joinedAt)},` : ""}
                        {" "}
                        with every session, calibration and milestone. It cannot be undone. Type their full name to confirm.
                    </p>
                    <Field
                        label="Patient Name"
                        icon={<User />}
                        autoComplete="off"
                        invalid={invalid}
                        shake={attempt}
                        value={confirmation}
                        onChange={(event) =>
                        {
                            setConfirmation(event.target.value);
                            setInvalid(false);
                        }}
                        autoFocus
                    />
                    <div className={styles.actions}>
                        <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
                        <Button type="submit" variant="dark" icon={<Delete />} busy={busy}>Delete Patient</Button>
                    </div>
                </form>
            </Dialog>
        </div>
    );
}
