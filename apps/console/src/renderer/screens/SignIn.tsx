import { isEmail, MAXIMUM_LENGTH, normalizeEmail, PATIENT_MINIMUM_LENGTH } from "@hara/accounts";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useIntent } from "../Intents";
import Hints, { type IHint } from "../ui/Hints";
import { EASE } from "../ui/Motion";
import { useShake } from "../ui/Shake";
import { notify } from "../ui/Toast";
import Wordmark from "../ui/Wordmark";
import screen from "./Screen.module.css";
import styles from "./SignUp.module.css";

const CODE_DIGITS = 6;

const STEPS = [
    { id: "account", title: "Enter Your Email", type: "email", label: "Email" },
    { id: "password", title: "Enter Your Password", type: "password", label: "Password" },
    { id: "code", title: "Check Your Email", type: "text", label: "6-Digit Code" },
    { id: "newPassword", title: "Choose a New Password", type: "password", label: "New Password" },
] as const;

type StepID = typeof STEPS[number]["id"];

const RESET_FROM = 2;

const ENTER_LABELS: Record<StepID, string> = { account: "Continue", password: "Sign In", code: "Continue", newPassword: "Save" };

interface ISignInProps
{
    onDone: (id: string, password: string) => Promise<string | null>;
    onSendResetCode: (email: string) => Promise<string | null>;
    onResetPassword: (email: string, code: string, password: string) => Promise<string | null>;
    onBack: () => void;
}

export default function SignIn({ onDone, onSendResetCode, onResetPassword, onBack }: ISignInProps)
{
    const [index, setIndex] = useState(0);
    const [travel, setTravel] = useState(1);
    const [values, setValues] = useState<Record<StepID, string>>({ account: "", password: "", code: "", newPassword: "" });
    const [busy, setBusy] = useState(false);
    const [field, shakeField] = useShake<HTMLLabelElement>();
    const step = STEPS[index] ?? STEPS[0];
    const email = normalizeEmail(values.account);
    const resetting = index >= RESET_FROM;
    const visible = resetting ? STEPS.slice(RESET_FROM) : STEPS.slice(0, RESET_FROM);
    const note = step.id === "code"
        ? `If ${email} has an account, we sent it a code.`
        : step.id === "newPassword"
            ? `At least ${PATIENT_MINIMUM_LENGTH} characters.`
            : "";

    function go(next: number): void
    {
        setTravel(next >= index ? 1 : -1);
        setIndex(next);
    }

    function fail(message: string): void
    {
        shakeField();
        notify(message);
    }

    function run(pending: Promise<string | null>, success: () => void, clear?: StepID): void
    {
        setBusy(true);
        void pending.then((message) =>
        {
            setBusy(false);
            if (message)
            {
                if (clear)
                {
                    setValues(current => ({ ...current, [clear]: "" }));
                }
                fail(message);
                return;
            }
            success();
        });
    }

    function forgot(): void
    {
        if (!isEmail(email))
        {
            go(0);
            fail("Enter Your Email First");
            return;
        }
        run(onSendResetCode(email), () =>
        {
            setValues(current => ({ ...current, code: "", newPassword: "" }));
            go(RESET_FROM);
        });
    }

    function next(): void
    {
        switch (step.id)
        {
            case "account":
                if (!isEmail(email))
                {
                    fail("Enter a Valid Email");
                    return;
                }
                go(1);
                return;
            case "password":
                if (!values.password)
                {
                    fail("Enter Your Password");
                    return;
                }
                run(onDone(values.account, values.password), () => undefined, "password");
                return;
            case "code":
                if (values.code.length !== CODE_DIGITS)
                {
                    fail("Enter the 6-Digit Code From Your Email");
                    return;
                }
                go(3);
                return;
            case "newPassword":
                if (values.newPassword.length < PATIENT_MINIMUM_LENGTH)
                {
                    fail(`Use at Least ${PATIENT_MINIMUM_LENGTH} Characters`);
                    return;
                }
                run(onResetPassword(email, values.code, values.newPassword), () =>
                {
                    notify("Password Changed", "success");
                    run(onDone(email, values.newPassword), () => undefined);
                }, "newPassword");
        }
    }

    useIntent((intent) =>
    {
        if (busy)
        {
            return false;
        }
        if (intent === "select")
        {
            next();
            return true;
        }
        if (intent === "down" && step.id === "password")
        {
            forgot();
            return true;
        }
        if (intent === "back")
        {
            if (index === 0)
            {
                onBack();
            }
            else
            {
                go(index === RESET_FROM ? 1 : index - 1);
            }
            return true;
        }
        return false;
    });

    function change(raw: string): void
    {
        const value = step.id === "account"
            ? raw.replace(/\s/g, "")
            : step.id === "code"
                ? raw.replace(/\D/g, "").slice(0, CODE_DIGITS)
                : raw;
        setValues({ ...values, [step.id]: value });
    }

    const hints: IHint[] = [
        ...(step.id === "password" ? [{ finger: "pinky" as const, key: "↓", label: "Forgot Password" }] : []),
        { finger: "middle", key: "Enter", label: ENTER_LABELS[step.id] },
        { finger: "thumb", key: "Esc", label: "Back" },
    ];

    return (
        <div className={screen.screen}>
            <div className={screen.top}>
                <Wordmark className={screen.brand} />
                <ol className={styles.dots} aria-label={resetting ? "Password Reset Steps" : "Sign In Steps"}>
                    {visible.map(entry => <li key={entry.id} className={STEPS.indexOf(entry) <= index ? styles.done : ""} />)}
                </ol>
            </div>
            <div className={styles.stage}>
                <AnimatePresence mode="wait" initial={false} custom={travel}>
                    <motion.form
                        key={step.id}
                        className={styles.card}
                        custom={travel}
                        variants={{
                            enter: (sign: number) => ({ opacity: 0, x: sign * 60 }),
                            center: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } },
                            leave: (sign: number) => ({ opacity: 0, x: sign * -60, transition: { duration: 0.2, ease: EASE } }),
                        }}
                        initial="enter"
                        animate="center"
                        exit="leave"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            next();
                        }}
                    >
                        <div className={screen.heading}>
                            <h1>{step.title}</h1>
                            {note && <p>{note}</p>}
                        </div>
                        <label ref={field} className={styles.field}>
                            <span>{step.label}</span>
                            <input
                                autoFocus
                                type={step.type}
                                inputMode={step.id === "code" ? "numeric" : undefined}
                                maxLength={step.id === "account" ? 254 : step.id === "code" ? CODE_DIGITS : MAXIMUM_LENGTH}
                                autoComplete="off"
                                value={values[step.id]}
                                onChange={event => change(event.target.value)}
                            />
                        </label>
                    </motion.form>
                </AnimatePresence>
            </div>
            <div className={screen.foot}>
                <Hints hints={hints} />
            </div>
        </div>
    );
}
