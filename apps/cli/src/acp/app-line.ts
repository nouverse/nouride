/**
 * The line to a Nouride somewhere, for `nouride acp` with the key of an app connected there: its `/mcp`, spoken as any
 * app speaks it. What an editor can do through it is what that connection may, and no more.
 */

import type { Speaker } from "@nouride/acp";
import { McpAuthRequiredError, McpClient, McpError, type McpImage, streamableHttpTransport } from "@nouride/mcp";
import { STEPS_HEARD } from "@nouride/shared";

/** The longest one call may take: well past what one waits here (`app.ts`), and time for a large file on a slow line. */
const CALL_MS = 120_000;

/** Nouride answered, and will not do it: its own words. */
export class Refused extends Error {
  override name = "Refused";
}

/** No answer came, or none of Nouride's own. The same call may go through in a moment. */
export class Lost extends Error {
  override name = "Lost";
}

export interface CallHow {
  /** The rows of the work, as they are written. */
  hear?: (rows: unknown[]) => void;
  /** Lets go of the call: what it waits for goes on. */
  signal?: AbortSignal;
}

export class AppLine {
  private client: McpClient | undefined;
  private opening: Promise<McpClient> | undefined;
  private editor: Speaker | undefined;

  constructor(private readonly to: { url: string; key: string; version: string }) {}

  /** The connection goes by the editor's name there, where it was given none of its own. */
  from(editor: Speaker): void {
    this.editor = editor;
  }

  /** What a tool answers, as data. Fails with `Refused`, with `Lost`, or with words for what is wrong with the line. */
  async call<T>(tool: string, args: Record<string, unknown>, { hear, signal }: CallHow = {}): Promise<{ data: T; pictures: McpImage[] }> {
    const answer = await this.reach(async (client) =>
      client.callTool(tool, args, {
        ...(signal ? { signal } : {}),
        ...(hear ? { onProgress: ({ meta }) => (Array.isArray(meta?.[STEPS_HEARD]) ? hear(meta[STEPS_HEARD]) : undefined) } : {}),
      }),
    );
    if (answer.isError) throw new Refused(answer.text);
    return { data: answer.structured as T, pictures: answer.images };
  }

  /** The tools the connection has now: its permissions may have changed since the last look. */
  async tools(): Promise<string[]> {
    return (await this.reach((client) => client.listTools())).map(({ name }) => name);
  }

  private async reach<T>(ask: (client: McpClient) => Promise<T>): Promise<T> {
    try {
      return await ask(this.client?.connected ? this.client : await (this.opening ??= this.open().finally(() => (this.opening = undefined))));
    } catch (err) {
      throw this.said(err);
    }
  }

  private async open(): Promise<McpClient> {
    const { url, key, version } = this.to;
    const client = new McpClient({
      name: "Nouride",
      // A key is refused as a login is, so that one which opens nothing any more is told from every other failure.
      transport: streamableHttpTransport({ url, timeoutMs: CALL_MS, auth: { headers: async () => ({ authorization: `Bearer ${key}` }), unauthorized: async () => false } }),
      timeoutMs: CALL_MS,
      followTools: false,
      clientInfo: { name: "nouride acp", ...this.editor, version: this.editor?.version ?? version },
    });
    await client.connect();
    return (this.client = client);
  }

  /** Why a call failed, for the person at the editor, who set this up and has to put it right. */
  private said(err: unknown): Error {
    const { url } = this.to;
    if (err instanceof McpAuthRequiredError) return new Error("This key opens nothing any more. Make a new one on Nouride's Connected apps page, and give it to this app as NOURIDE_TOKEN.");
    if (!(err instanceof McpError)) return err instanceof Error ? err : new Error(String(err));
    if (err.status === 404) return new Error(`There is no Nouride at ${url}, or its connected apps are switched off there.`);
    if (err.status === 413) return new Error("This is more than goes with one message there. Send fewer files, or smaller ones.");
    if (err.status === 429) return new Lost("Nouride was asked too much in a minute. Try again in a moment.");
    const later = err.unanswered || err.status === 408 || (err.status ?? 0) >= 500;
    return later ? new Lost(`Nouride cannot be reached at ${url}.`) : err;
  }
}
