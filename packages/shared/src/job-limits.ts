/**
 * How long a background job may be quiet before its agent says it is still running. Apart from the config's types, since
 * three things hold a value to it: the daemon's setting (`[jobs] quiet_after_minutes`), an agent's own, and its form.
 */

/** The longest that wait may be, in minutes: a day. Past it a notice is about a job nobody remembers starting. */
export const JOB_QUIET_MINUTES_MAX = 24 * 60;
