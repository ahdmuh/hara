/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as Access from "../Access.js";
import type * as Accounts from "../Accounts.js";
import type * as Admin from "../Admin.js";
import type * as Audit from "../Audit.js";
import type * as Clinician from "../Clinician.js";
import type * as Mail from "../Mail.js";
import type * as Patients from "../Patients.js";
import type * as RateLimits from "../RateLimits.js";
import type * as Retention from "../Retention.js";
import type * as Seed from "../Seed.js";
import type * as Summary from "../Summary.js";
import type * as Sync from "../Sync.js";
import type * as Totp from "../Totp.js";
import type * as TwoFactor from "../TwoFactor.js";
import type * as VerificationCodes from "../VerificationCodes.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  Access: typeof Access;
  Accounts: typeof Accounts;
  Admin: typeof Admin;
  Audit: typeof Audit;
  Clinician: typeof Clinician;
  Mail: typeof Mail;
  Patients: typeof Patients;
  RateLimits: typeof RateLimits;
  Retention: typeof Retention;
  Seed: typeof Seed;
  Summary: typeof Summary;
  Sync: typeof Sync;
  Totp: typeof Totp;
  TwoFactor: typeof TwoFactor;
  VerificationCodes: typeof VerificationCodes;
  auth: typeof auth;
  crons: typeof crons;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
};
