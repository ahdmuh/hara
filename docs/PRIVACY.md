# Data and Privacy

## What We Keep

| Data | Where | How Long |
| --- | --- | --- |
| Patient account: name, email, birthday | Convex, Canada (Central) | Until the patient is deleted |
| Hand data: calibrations, sessions, milestones | The patient's computer first, then Convex | Until the patient is deleted |
| Staff accounts: name, email, role, password hash, two-factor secret | Convex | Until the account is removed |
| Access log: who viewed or changed which patient, and when | Convex | For the length of the study, including after a patient is deleted |
| Link codes | Convex | Expire after 30 days; unused codes are deleted 30 days later |
| Rate limit counters | Convex | Deleted daily once their window ends |
| Two-factor approvals for a session | Convex | Deleted after 30 days, so staff enter a code again |
| Email codes for sign-up and password reset, stored hashed | Convex | Expire after 15 minutes; deleted a day later |

Passwords are stored only as hashes. Invitation, verification and reset emails go through Resend, which receives the recipient's name, email and a temporary password or 6-digit code, but no patient data.

A daily job (`convex/crons.ts`) deletes expired records.

## Deleting a Patient

Admins never see patient data, so a patient who asks to be deleted is removed by a maintainer with `bunx convex run --prod Patients:deleteByEmail '{"email": "…"}'`. This deletes the account, its sign-in details, and every session, calibration and milestone, and clears the link code that pointed to it. Access log entries stay, since they hold only IDs.

The patient's computer keeps its own copy in `hara.sqlite` in the console's app data folder until the console is uninstalled or that file is deleted. Signing out does not remove it. Finger readings in that file are encrypted with AES-256-GCM and the owner's email is stored only as a keyed hash. The key sits in `hara.key`, protected by the operating system's keychain, so copying the database alone reveals neither.

## Reading the Access Log

Each clinician reads the latest 200 entries about their own patients and their own link codes under Access Log in the portal. Admins have no access log view; a maintainer can read every entry with `bunx convex data accessLogs --prod`.

Each entry records the staff member, the action (`viewPatient`, `updateTargets`, `updateDescription`, `createCode`, `revokeCode`, `addClinician`, `resetClinician`, and `deletePatient` for older entries), the patient or staff member affected, and the time.

## End of Study

Export what the ethics protocol requires with `bunx convex export --prod`, then delete the remaining data.
