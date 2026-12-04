import { useQuery } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import { useDeferredValue, useMemo, useState } from "react";
import { api } from "../../../../convex/_generated/api";
import AutoHeight from "../ui/AutoHeight";
import { Search } from "../ui/Icons";
import { EASE, LIST_LAYOUT, LIST_ROW } from "../ui/Motion";
import styles from "./Admin.module.css";
import { fullDate } from "./Format";

const ACTIONS: Record<string, string> = {
    viewPatient: "Viewed Patient",
    updateTargets: "Changed Targets",
    updateDescription: "Changed Description",
    createCode: "Created Link Code",
    revokeCode: "Revoked Link Code",
    addClinician: "Added Clinician",
    resetClinician: "Reset Clinician Password",
    deletePatient: "Deleted Patient",
};

const TIME = new Intl.DateTimeFormat("en-CA", { hour: "numeric", minute: "2-digit" });

const DELETED = "Deleted Account";

const EMPTY_TRANSITION = { duration: 0.4, ease: EASE };

const NONE_SHOWN = { opacity: 1, transition: { duration: 0.24, ease: EASE } };

export default function AccessLog()
{
    const data = useQuery(api.Clinician.accessLog);
    const entries = useMemo(() => (data ?? []).map(entry => ({
        ...entry,
        actor: entry.actor ?? DELETED,
        target: entry.patient === undefined && entry.subject === undefined ? "" : entry.patient ?? entry.subject ?? DELETED,
    })), [data]);
    const [query, setQuery] = useState("");
    const deferred = useDeferredValue(query);

    const visible = useMemo(() =>
    {
        const needle = deferred.trim().toLowerCase();
        return entries.filter(entry => !needle || `${entry.actor} ${entry.target} ${ACTIONS[entry.action] ?? ""}`.toLowerCase().includes(needle));
    }, [entries, deferred]);

    return (
        <div className={styles.admin}>
            <div className={styles.head}>
                <h1>Access Log</h1>
                <div className={styles.tools}>
                    <label className={styles.search}>
                        <Search />
                        <input type="search" placeholder="Search people or actions" value={query} onChange={event => setQuery(event.target.value)} aria-label="Search Access Log" />
                    </label>
                </div>
            </div>
            {entries.length > 0 && (
                <AutoHeight className={styles.card}>
                    <ul className={styles.list}>
                        <AnimatePresence mode="popLayout">
                            {visible.map((entry, index) => (
                                <motion.li
                                    key={entry.id}
                                    layout="position"
                                    className={styles.logRow}
                                    variants={LIST_ROW}
                                    custom={index}
                                    initial="hidden"
                                    animate="shown"
                                    exit="gone"
                                    transition={LIST_LAYOUT}
                                >
                                    <span className={styles.meta}>
                                        <small>{TIME.format(entry.at)}</small>
                                        {fullDate(entry.at)}
                                    </span>
                                    <span className={styles.meta}>
                                        <small>Who</small>
                                        {entry.actor}
                                    </span>
                                    <span className={styles.meta}>
                                        <small>Action</small>
                                        {ACTIONS[entry.action] ?? entry.action}
                                    </span>
                                    <span className={styles.meta}>
                                        <small>About</small>
                                        {entry.target || "Not Applicable"}
                                    </span>
                                </motion.li>
                            ))}
                            {visible.length === 0 && (
                                <motion.li key="none" className={styles.none} initial={{ opacity: 0 }} animate={NONE_SHOWN}>
                                    No entries match your search.
                                </motion.li>
                            )}
                        </AnimatePresence>
                    </ul>
                </AutoHeight>
            )}
            {data !== undefined && entries.length === 0 && (
                <motion.div className={styles.empty} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={EMPTY_TRANSITION}>
                    <strong>Nothing Logged Yet</strong>
                    <p>Each time someone views or changes one of your patients’ records, or you create or revoke a link code, it appears here.</p>
                </motion.div>
            )}
            {entries.length > 0 && <p className={styles.footnote}>Showing the latest 200 entries.</p>}
        </div>
    );
}
