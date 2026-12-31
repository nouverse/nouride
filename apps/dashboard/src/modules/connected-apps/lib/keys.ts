/**
 * The keys made here since the page was loaded, by their connection. Nouride keeps a key's fingerprint alone, so this is
 * the only copy outside the app it is for: in memory, never in the browser's storage, and gone once the app is set up.
 */

const made = new Map<string, string>();

/** Under what the key is that saves a connection's sessions, beside the one its app has. */
export const sessionsOf = (connection: string): string => `${connection}/sessions`;

export const keyOf = (connection: string): string | null => made.get(connection) ?? null;
export const keepKey = (connection: string, key: string): void => void made.set(connection, key);
export const forgetKey = (connection: string): void => void made.delete(connection);

/** A key as it is shown: enough to tell it from another. What is copied is the whole. */
export const masked = (key: string): string => `${key.slice(0, key.indexOf("_") + 1)}••••••${key.slice(-4)}`;
