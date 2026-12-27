/**
 * What one reply may spend (`routes/policy.ts`): how many tool round-trips, and how many seconds without a step.
 */

export interface ToolIterationsPolicy {
  maxToolIterations: number;
  /** The bounds travel with the value, so a form cannot offer a number the daemon will refuse. */
  min: number;
  max: number;
  editable: boolean;
}

export interface TurnSecondsPolicy {
  turnSeconds: number;
  min: number;
  max: number;
  editable: boolean;
}
