/**
 * The folder an import keeps what this install held before it in, by its name. Beside the install's data, and on another
 * disk beside, or inside, the folder it was moved out of (`modules/transfer/moves.ts`). Inside one it is no part of what
 * that folder holds: an export, a snapshot and the next import each leave it where it is.
 */

export const keptName = (now: number): string => `before-import-${new Date(now).toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;

export const keptByImport = (name: string): boolean => /^\.?before-import-\d{4}-\d\d-\d\dT/.test(name);
