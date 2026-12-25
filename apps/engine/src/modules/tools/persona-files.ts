/**
 * The files an agent's persona is made of: who it is, its rules and its boundaries. They change only through the
 * `persona` tool, which asks an admin; the file tools refuse them to the agent itself (`not-by-hand.ts`).
 */

export const PERSONA_FILES = ["SOUL.md", "IDENTITY.md", "AGENTS.md"] as const;
export type PersonaFile = (typeof PERSONA_FILES)[number];
