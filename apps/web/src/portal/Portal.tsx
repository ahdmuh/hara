import { useQuery } from "convex/react";
import { motion } from "motion/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import { Link, matchPath, usePath } from "../Router";
import { Key } from "../ui/Icons";
import { SPRING } from "../ui/Motion";
import AccessLog from "./AccessLog";
import styles from "./Admin.module.css";
import PatientDetail from "./PatientDetail";
import PatientList from "./PatientList";
import PinDialog from "./PinDialog";
import Shell from "./Shell";

const TABS = [
    { path: "/patients", label: "Patients" },
    { path: "/access-log", label: "Access Log" },
] as const;

export default function Portal()
{
    const path = usePath();
    const [pinOpen, setPinOpen] = useState(false);
    const detail = matchPath("/patients/:id", path);
    useQuery(api.Clinician.patients);

    return (
        <Shell
            role="clinician"
            home="/patients"
            page={path}
            action={{ label: "Link Patient", icon: <Key />, onClick: () => setPinOpen(true) }}
        >
            {() => (
                <>
                    {detail?.id
                        ? <PatientDetail id={detail.id} />
                        : (
                                <div className={styles.admin}>
                                    <nav className={styles.tabs} aria-label="Portal Sections">
                                        {TABS.map(entry => (
                                            <Link
                                                key={entry.path}
                                                to={entry.path}
                                                aria-current={path === entry.path ? "page" : undefined}
                                                className={`${styles.tab} ${path === entry.path ? styles.selected : ""}`}
                                            >
                                                {path === entry.path && <motion.span layoutId="portalTab" className={styles.pill} transition={SPRING} />}
                                                <span>{entry.label}</span>
                                            </Link>
                                        ))}
                                    </nav>
                                    {path === "/access-log" ? <AccessLog /> : <PatientList />}
                                </div>
                            )}
                    <PinDialog open={pinOpen} onClose={() => setPinOpen(false)} />
                </>
            )}
        </Shell>
    );
}
