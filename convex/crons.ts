import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily("purge expired records", { hourUTC: 9, minuteUTC: 0 }, internal.Retention.purge, {});

export default crons;
