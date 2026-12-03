# Development

## Setup

```sh
bun install
bun run check
bun run dev
```

Run `bunx convex dev` once to sign in to Convex and write `.env.local`.

Both deployments, `production` and `development`, run in Convex's Canada (Central) region so participant data stays in Canada. Deploy production with `bunx convex deploy`.

`bun run dev` connects to the `development` deployment and shows Development Backend on the start screen. Clinician codes only work on the deployment that made them, so a code from projecthara.ca (production) won't link a patient in `bun run dev`. To test linking locally, run the portal against development with `bun run dev:web`. To use codes from projecthara.ca, run `bun run prod`, which starts the console against `production`.

Create the first admin with `bunx convex run Accounts:bootstrapAdmin '{"name": "…", "email": "…"}'`. It emails a temporary password.

Clinicians and admins set up an authenticator app on first sign-in. If someone loses their device, an admin's Send Password Reset clears it; for an admin, run `bunx convex run TwoFactor:reset '{"email": "…"}'`.

Patient sign-up is limited to 3 accounts per IP address a day. To exempt your own network while testing, set a comma-separated allowlist: `bunx convex env set RATE_LIMIT_ALLOWLIST "<your IP>"`.

`bun run dev` uses keyboard input: keys 1 to 5 close the thumb to pinky (hold Shift to open), so a quick press is a finger tap. Arrows, Enter and Esc also navigate. Run `VITE_INPUT=device bun run dev` to read the device.

## Commits

Prefix commit messages with a type and an optional scope: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.

- `feat: add calibration screen`
- `fix(dev): correct grip sensor offset`

## Pull Requests

### Story ID

Every PR must reference its associated story ID (`HARA-<id>`) in the branch name and PR title. Branches use PascalCase after the ID.

- Branch: `HARA-42_CalibrationFlow`
- PR title: `HARA-42: Calibration Flow`

### Description

```md
## Objective

<One or two sentences on the purpose of this PR and why.>

## Overview

**<Feature / Change>:** <What was added, changed, or removed.>

**Misc. Changes:** <Smaller changes that don't warrant their own entry.>

## Testing

- As a user of <Feature>, I expect that when I <action>, <result> happens.

**Reviewer Note:** <Where the meaningful changes are and what deserves the most attention.>

**Edit:** <Only if the PR changed after the description was written.>
```

Testing should cover the story's acceptance criteria.

Installers are built by the **Release** workflow, which runs only when started from the Actions tab or when a `v*` tag is pushed. A tag also publishes a GitHub release. Participant install steps are in [INSTALLING.md](INSTALLING.md).
