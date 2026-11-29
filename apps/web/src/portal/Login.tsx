import { useSignInWithUsernamePassword } from "@convex-dev/auth/methods/username-password/react";
import { isEmail, LEAKED_LABEL, MINIMUM_LENGTH, normalizeEmail, PASSWORD_RULES, timesLeaked } from "@hara/accounts";
import { useAction } from "convex/react";
import { AnimatePresence, motion } from "motion/react";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../../../convex/_generated/api";
import handPoster from "../assets/shared/hara-hand.jpg";
import handVideo from "../assets/shared/hara-hand.mp4";
import { navigate } from "../Router";
import { siteHref } from "../Site";
import Button, { LinkButton } from "../ui/Button";
import Field from "../ui/Field";
import { ArrowLeft, ArrowRight, Check, Close, Lock, Mail, Shield } from "../ui/Icons";
import { EASE, RISE, STAGGER } from "../ui/Motion";
import { useToast } from "../ui/Toast";
import Wordmark from "../ui/Wordmark";
import { homeFor, isReady, useAccount, useSignOut } from "./Auth";
import styles from "./Login.module.css";

type FieldName = "email" | "password" | "current" | "newPassword" | "confirmation" | "code";
type Stage = "signIn" | "forgot" | "reset" | "password" | "enroll" | "verify";
type Recovery = "forgot" | "reset" | null;

const EMPTY: Record<FieldName, string> = { email: "", password: "", current: "", newPassword: "", confirmation: "", code: "" };

const SUBMIT: Record<Stage, string> = {
    signIn: "Sign In",
    forgot: "Email Me a Code",
    reset: "Reset Password",
    password: "Set Password",
    enroll: "Turn On Two-Factor",
    verify: "Verify",
};

const RESET_ERRORS: Record<string, [string, string, FieldName[]]> = {
    INVALID_EMAIL_CODE: ["Incorrect Code", "Use the newest code from your email, or request another.", ["code"]],
    WEAK_PASSWORD: ["Password Too Weak", "Meet every requirement listed below the field.", ["newPassword"]],
    BREACHED_PASSWORD: ["Password Has Leaked Before", "Choose one that hasn't appeared in a breach.", ["newPassword"]],
    RATE_LIMITED: ["Too Many Attempts", "Wait 15 minutes, then try again.", []],
    INVALID_EMAIL: ["Check Your Email", "Enter the email you sign in with.", ["email"]],
};

const QR_COLORS = { dark: "#16161a", light: "#ffffff" };

export default function Login()
{
    const toast = useToast();
    const { loading, account } = useAccount();
    const { signIn } = useSignInWithUsernamePassword(api.auth);
    const changePassword = useAction(api.Accounts.changePassword);
    const requestReset = useAction(api.VerificationCodes.requestReset);
    const resetPassword = useAction(api.VerificationCodes.resetPassword);
    const [recovery, setRecovery] = useState<Recovery>(null);
    const [leak, setLeak] = useState<{ password: string; leaked: boolean } | null>(null);
    const beginTwoFactor = useAction(api.TwoFactor.begin);
    const verifyTwoFactor = useAction(api.TwoFactor.verify);
    const [enrolment, setEnrolment] = useState<{ secret: string; image: string } | null>(null);
    const signOut = useSignOut();
    const [temporary, setTemporary] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [invalid, setInvalid] = useState<FieldName[]>([]);
    const [values, setValues] = useState(EMPTY);
    const target: Stage | null = !account ? "signIn" : account.passwordChangeRequired ? "password" : account.twoFactor === "verify" ? "verify" : account.twoFactor === "enroll" ? "enroll" : null;
    const [ready, setReady] = useState(false);
    const [shownStage, setShownStage] = useState<Stage>(target ?? "signIn");
    const stage = target === "signIn" && recovery ? recovery : target ?? shownStage;

    if (!loading && !ready)
    {
        setReady(true);
    }
    if (stage !== shownStage)
    {
        setShownStage(stage);
        setValues(current => ({ ...EMPTY, email: current.email }));
        setInvalid([]);
        setBusy(false);
    }

    useEffect(() =>
    {
        if (account && isReady(account))
        {
            toast.clear();
            navigate(homeFor(account), { replace: true });
        }
    }, [account, toast]);

    useEffect(() =>
    {
        const password = values.newPassword;
        if (password.length < MINIMUM_LENGTH)
        {
            return;
        }
        let active = true;
        const timer = window.setTimeout(() =>
        {
            void timesLeaked(password).then((count) =>
            {
                if (active)
                {
                    setLeak({ password, leaked: (count ?? 0) > 0 });
                }
            });
        }, 350);
        return () =>
        {
            active = false;
            window.clearTimeout(timer);
        };
    }, [values.newPassword]);

    useEffect(() =>
    {
        if (stage !== "enroll" || enrolment)
        {
            return;
        }
        let active = true;
        void beginTwoFactor({}).then(async (result) =>
        {
            if (active && result.status === "complete")
            {
                const image = await QRCode.toDataURL(result.uri, { margin: 0, width: 360, color: QR_COLORS });
                setEnrolment({ secret: result.secret, image });
            }
        });
        return () =>
        {
            active = false;
        };
    }, [stage, enrolment, beginTwoFactor]);

    function update(key: FieldName, value: string): void
    {
        setValues(current => ({ ...current, [key]: value }));
        setInvalid(current => current.filter(entry => entry !== key));
    }

    function fail(title: string, message: string, fields: FieldName[]): void
    {
        toast.error(title, message);
        setInvalid(fields);
        setAttempt(value => value + 1);
    }

    async function submitSignIn(): Promise<boolean>
    {
        const email = normalizeEmail(values.email);
        if (!email || !values.password)
        {
            fail("Missing Details", "Enter your email and password.", [!email ? "email" : "password"]);
            return false;
        }
        const result = await signIn({ username: email, password: values.password });
        if (result.status === "complete")
        {
            setTemporary(values.password);
            return true;
        }
        setValues(current => ({ ...current, password: "" }));
        const error = result.userError.error;
        if (error === "RATE_LIMITED")
        {
            fail("Too Many Attempts", "Wait a minute before trying again.", []);
        }
        else if (error === "OTHER_ERROR")
        {
            fail("Could Not Sign In", "Check your connection and try again.", []);
        }
        else
        {
            fail("Incorrect Email or Password", "Check your details and try again.", ["email", "password"]);
        }
        return false;
    }

    async function submitSetup(): Promise<void>
    {
        const current = temporary ?? values.current;
        if (values.newPassword !== values.confirmation)
        {
            fail("Passwords Do Not Match", "Enter the same new password twice.", ["confirmation"]);
            return;
        }
        try
        {
            const result = await changePassword({ currentPassword: current, newPassword: values.newPassword });
            if (result.status === "complete")
            {
                setValues(EMPTY);
                setTemporary(null);
                toast.success("Password Set", "Your account is ready.");
                return;
            }
            if (result.error === "INVALID_CREDENTIALS")
            {
                setTemporary(null);
                fail("Temporary Password Incorrect", "Enter the temporary password from your email.", ["current"]);
            }
            else if (result.error === "RATE_LIMITED")
            {
                fail("Too Many Attempts", "Wait a minute before trying again.", []);
            }
            else if (result.error === "BREACHED_PASSWORD")
            {
                fail("Password Has Leaked Before", "Choose one that hasn't appeared in a breach.", ["newPassword"]);
            }
            else
            {
                fail("Password Too Weak", "Meet every requirement listed below the field.", ["newPassword"]);
            }
        }
        catch
        {
            fail("Could Not Save", "Check your connection and try again.", []);
        }
    }

    function resetFailure(error: string): void
    {
        const [title, message, fields] = RESET_ERRORS[error] ?? ["Could Not Reset", "Check your connection and try again.", []];
        fail(title, message, fields);
    }

    async function submitForgot(): Promise<void>
    {
        const email = normalizeEmail(values.email);
        if (!isEmail(email))
        {
            fail("Check Your Email", "Enter the email you sign in with.", ["email"]);
            return;
        }
        try
        {
            const result = await requestReset({ email });
            if (result.status === "complete")
            {
                toast.success("Check Your Email", "If an account uses that email, we sent it a code.");
                setRecovery("reset");
                return;
            }
            resetFailure(result.error);
        }
        catch
        {
            resetFailure("");
        }
    }

    async function submitReset(): Promise<boolean>
    {
        const email = normalizeEmail(values.email);
        const code = values.code.replace(/\s/g, "");
        if (!/^\d{6}$/.test(code))
        {
            fail("Enter Your Code", "Enter all 6 digits from the email.", ["code"]);
            return false;
        }
        if (values.newPassword !== values.confirmation)
        {
            fail("Passwords Do Not Match", "Enter the same new password twice.", ["confirmation"]);
            return false;
        }
        try
        {
            const result = await resetPassword({ email, code, password: values.newPassword });
            if (result.status !== "complete")
            {
                resetFailure(result.error);
                return false;
            }
            toast.success("Password Changed", "Signing you in.");
            const signedIn = await signIn({ username: email, password: values.newPassword });
            setRecovery(null);
            return signedIn.status === "complete";
        }
        catch
        {
            resetFailure("");
            return false;
        }
    }

    async function submitCode(): Promise<boolean>
    {
        const code = values.code.replace(/\s/g, "");
        if (!/^\d{6}$/.test(code))
        {
            fail("Enter Your Code", "Enter all 6 digits from your app.", ["code"]);
            return false;
        }
        try
        {
            const result = await verifyTwoFactor({ code });
            if (result.status === "complete")
            {
                return true;
            }
            setValues(current => ({ ...current, code: "" }));
            if (result.error === "RATE_LIMITED")
            {
                fail("Too Many Attempts", "Wait 15 minutes, then try again.", []);
            }
            else if (result.error === "INVALID_CODE")
            {
                fail("Incorrect Code", "Use the newest code in your app.", ["code"]);
            }
            else
            {
                fail("Could Not Verify", "Sign in again and retry.", []);
            }
        }
        catch
        {
            fail("Could Not Verify", "Check your connection and try again.", []);
        }
        return false;
    }

    async function submit(event: FormEvent): Promise<void>
    {
        event.preventDefault();
        if (busy)
        {
            return;
        }
        setBusy(true);
        if (stage === "enroll" || stage === "verify")
        {
            if (!(await submitCode()))
            {
                setBusy(false);
            }
        }
        else if (stage === "forgot")
        {
            await submitForgot();
            setBusy(false);
        }
        else if (stage === "reset")
        {
            if (!(await submitReset()))
            {
                setBusy(false);
            }
        }
        else if (stage === "password")
        {
            await submitSetup();
            setBusy(false);
        }
        else if (!(await submitSignIn()))
        {
            setBusy(false);
        }
    }

    const isInvalid = (key: FieldName) => invalid.includes(key);
    const checked = leak?.password === values.newPassword && values.newPassword.length >= MINIMUM_LENGTH ? leak : null;
    const checks: { id: string; label: string; state: "met" | "failed" | "pending" }[] = [
        ...PASSWORD_RULES.map(rule => ({
            id: rule.id,
            label: rule.label,
            state: values.newPassword.length > 0 && rule.passes(values.newPassword, account?.email ?? normalizeEmail(values.email)) ? "met" as const : "pending" as const,
        })),
        { id: "leaked", label: LEAKED_LABEL, state: !checked ? "pending" : checked.leaked ? "failed" : "met" },
    ];
    const email = account?.email ?? "";
    const passwordFields = (
        <>
            <motion.div variants={RISE}>
                <Field
                    label="New Password"
                    name="newPassword"
                    type="password"
                    autoComplete="new-password"
                    icon={<Lock />}
                    invalid={isInvalid("newPassword")}
                    shake={attempt}
                    value={values.newPassword}
                    onChange={event => update("newPassword", event.target.value)}
                    autoFocus={temporary !== null}
                />
            </motion.div>
            <motion.ul variants={RISE} className={styles.rules} aria-label="Password Requirements">
                {checks.map(check => (
                    <li key={check.id} className={check.state === "met" ? styles.met : check.state === "failed" ? styles.failed : ""}>
                        <span className={styles.tick} aria-hidden="true">{check.state === "failed" ? <Close /> : <Check />}</span>
                        <span>{check.label}</span>
                        <span className="srOnly">{check.state === "met" ? "Met" : "Not Met"}</span>
                    </li>
                ))}
            </motion.ul>
            <motion.div variants={RISE}>
                <Field
                    label="Confirm Password"
                    name="confirmation"
                    type="password"
                    autoComplete="new-password"
                    icon={<Lock />}
                    invalid={isInvalid("confirmation")}
                    shake={attempt}
                    value={values.confirmation}
                    onChange={event => update("confirmation", event.target.value)}
                />
            </motion.div>
        </>
    );

    return (
        <div className={styles.page}>
            <motion.aside
                className={styles.screen}
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.9, ease: EASE }}
            >
                <video className={styles.video} src={handVideo} poster={handPoster} autoPlay muted loop playsInline aria-hidden="true" />
                <div className={styles.brand}>
                    <Wordmark className={styles.wordmark} animate delay={0.2} />
                    <motion.span
                        className={styles.portal}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.8, delay: 0.9, ease: EASE }}
                    >
                        Portal
                    </motion.span>
                </div>
            </motion.aside>
            <main className={styles.panel}>
                <LinkButton to={siteHref("/")} variant="ghost" size="small" icon={<ArrowLeft />} className={styles.back}>Home</LinkButton>
                <div className={styles.card}>
                    <AnimatePresence mode="wait" initial={false}>
                        {ready && (
                            <motion.form
                                key={stage}
                                className={styles.form}
                                onSubmit={submit}
                                noValidate
                                variants={STAGGER}
                                initial="hidden"
                                animate="shown"
                                exit="gone"
                            >
                                {(stage === "enroll" || stage === "verify") && (
                                    <>
                                        <motion.h1 variants={RISE}>{stage === "enroll" ? "Set Up Two-Factor" : "Enter Your Code"}</motion.h1>
                                        <motion.p variants={RISE} className={styles.note}>
                                            {stage === "enroll"
                                                ? "Scan this code with an authenticator app, then enter the 6-digit code it shows."
                                                : "Open your authenticator app and enter the 6-digit code."}
                                        </motion.p>
                                        {stage === "enroll" && (
                                            <motion.div variants={RISE} className={styles.enrol}>
                                                <div className={styles.qr}>
                                                    {enrolment && <img src={enrolment.image} alt="Two-Factor Setup Code" />}
                                                </div>
                                                <p className={styles.secret}>
                                                    <span>Setup Key</span>
                                                    <code>{enrolment?.secret.match(/.{1,4}/g)?.join(" ") ?? ""}</code>
                                                </p>
                                            </motion.div>
                                        )}
                                        <motion.div variants={RISE}>
                                            <Field
                                                label="6-Digit Code"
                                                name="code"
                                                inputMode="numeric"
                                                autoComplete="one-time-code"
                                                maxLength={7}
                                                icon={<Shield />}
                                                invalid={isInvalid("code")}
                                                shake={attempt}
                                                value={values.code}
                                                onChange={event => update("code", event.target.value.replace(/[^\d ]/g, ""))}
                                                autoFocus
                                            />
                                        </motion.div>
                                    </>
                                )}
                                {stage === "password" && (
                                    <>
                                        <motion.h1 variants={RISE}>Set Your Password</motion.h1>
                                        <motion.p variants={RISE} className={styles.note}>
                                            Replace your temporary password before continuing.
                                        </motion.p>
                                        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
                                        {temporary === null && (
                                            <motion.div variants={RISE}>
                                                <Field
                                                    label="Temporary Password"
                                                    name="current"
                                                    type="password"
                                                    autoComplete="current-password"
                                                    icon={<Lock />}
                                                    invalid={isInvalid("current")}
                                                    shake={attempt}
                                                    value={values.current}
                                                    onChange={event => update("current", event.target.value)}
                                                    autoFocus
                                                />
                                            </motion.div>
                                        )}
                                        {passwordFields}
                                    </>
                                )}
                                {stage === "forgot" && (
                                    <>
                                        <motion.h1 variants={RISE}>Reset Your Password</motion.h1>
                                        <motion.p variants={RISE} className={styles.note}>
                                            Enter the email you sign in with, and we'll send you a 6-digit code.
                                        </motion.p>
                                        <motion.div variants={RISE}>
                                            <Field
                                                label="Email"
                                                name="email"
                                                type="email"
                                                inputMode="email"
                                                autoComplete="username"
                                                spellCheck={false}
                                                icon={<Mail />}
                                                invalid={isInvalid("email")}
                                                shake={attempt}
                                                value={values.email}
                                                onChange={event => update("email", event.target.value)}
                                                autoFocus
                                            />
                                        </motion.div>
                                    </>
                                )}
                                {stage === "reset" && (
                                    <>
                                        <motion.h1 variants={RISE}>Choose a New Password</motion.h1>
                                        <motion.p variants={RISE} className={styles.note}>
                                            Enter the code we sent to
                                            {" "}
                                            <strong>{normalizeEmail(values.email)}</strong>
                                            , then your new password.
                                        </motion.p>
                                        <input type="email" name="email" autoComplete="username" value={normalizeEmail(values.email)} readOnly hidden />
                                        <motion.div variants={RISE}>
                                            <Field
                                                label="6-Digit Code"
                                                name="code"
                                                inputMode="numeric"
                                                autoComplete="one-time-code"
                                                maxLength={7}
                                                icon={<Shield />}
                                                invalid={isInvalid("code")}
                                                shake={attempt}
                                                value={values.code}
                                                onChange={event => update("code", event.target.value.replace(/[^\d ]/g, ""))}
                                                autoFocus
                                            />
                                        </motion.div>
                                        {passwordFields}
                                    </>
                                )}
                                {stage === "signIn" && (
                                    <>
                                        <motion.h1 variants={RISE}>Sign In</motion.h1>
                                        <motion.div variants={RISE}>
                                            <Field
                                                label="Email"
                                                name="email"
                                                type="email"
                                                inputMode="email"
                                                autoComplete="username"
                                                spellCheck={false}
                                                icon={<Mail />}
                                                invalid={isInvalid("email")}
                                                shake={attempt}
                                                value={values.email}
                                                onChange={event => update("email", event.target.value)}
                                                autoFocus
                                            />
                                        </motion.div>
                                        <motion.div variants={RISE}>
                                            <Field
                                                label="Password"
                                                name="password"
                                                type="password"
                                                autoComplete="current-password"
                                                icon={<Lock />}
                                                invalid={isInvalid("password")}
                                                shake={attempt}
                                                value={values.password}
                                                onChange={event => update("password", event.target.value)}
                                            />
                                        </motion.div>
                                    </>
                                )}
                                <motion.div variants={RISE}>
                                    <Button type="submit" size="large" busy={busy} iconAfter={<ArrowRight />} className={styles.submit}>
                                        {SUBMIT[stage]}
                                    </Button>
                                </motion.div>
                                {stage === "signIn" && (
                                    <motion.button variants={RISE} type="button" className={styles.switch} onClick={() => setRecovery("forgot")}>
                                        Forgot Your Password?
                                    </motion.button>
                                )}
                                {(stage === "forgot" || stage === "reset") && (
                                    <motion.button variants={RISE} type="button" className={styles.switch} onClick={() => setRecovery(null)}>
                                        Back to Sign In
                                    </motion.button>
                                )}
                                {stage !== "signIn" && stage !== "forgot" && stage !== "reset" && (
                                    <motion.button variants={RISE} type="button" className={styles.switch} onClick={() => void signOut()}>
                                        Use a Different Account
                                    </motion.button>
                                )}
                            </motion.form>
                        )}
                    </AnimatePresence>
                </div>
            </main>
        </div>
    );
}
