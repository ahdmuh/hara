import styles from "./Avatar.module.css";
import { Briefcase, User } from "./Icons";

const KINDS = {
    patient: { Icon: User, color: "#0a84ff" },
    clinician: { Icon: Briefcase, color: "#0f766e" },
} as const;

interface IAvatarProps
{
    kind: keyof typeof KINDS;
    size?: number;
    className?: string;
}

export default function Avatar({ kind, size = 36, className }: IAvatarProps)
{
    const { Icon, color } = KINDS[kind];
    return (
        <span className={`${styles.avatar} ${className ?? ""}`} style={{ width: size, height: size, background: color }} aria-hidden="true">
            <Icon width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} />
        </span>
    );
}
