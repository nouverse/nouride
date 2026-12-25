/**
 * The mark in the environment of every command an agent runs: its own shell's, a job's, its coding CLI's. The daemon's
 * CLI reads it, so that a change a person has to be asked about is not made by a line that asked nobody.
 *
 * It holds nobody in who means to get out, since a command may leave it out of what it starts. What an agent may reach
 * is held by its own user on the machine; where the agents share the daemon's, this is one more thing between a clever
 * line and a changed setting.
 */
export const AGENT_COMMAND = "NOURIDE_AGENT_COMMAND";
