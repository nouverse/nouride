/**
 * Where the box to write in would be, for a conversation that lives on a chat app: a calm note that it is read here and
 * answered there. In place of the composer rather than a composer turned off, so nothing invites a message that could
 * not be sent. The same note says so of an agent that was deleted, and of an account that only looks.
 */

import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { type HeldOn, platformName } from "@/commons/lib/platform";

function Note({ of, children }: { /** What the box is not there for, for a test to tell the notes apart. */ of: "app" | "deleted" | "account"; children: ReactNode }) {
  return (
    // Its foot clear of a phone's home indicator, as the composer's is.
    <div className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div role="note" data-nothing-written={of} className="mx-auto flex max-w-3xl items-center gap-3 rounded-[20px] border border-dashed border-base-content/15 bg-base-100/60 px-4 py-3.5 text-sm text-base-content/70">
        <Lock size={16} className="shrink-0 text-base-content/65" aria-hidden="true" />
        <span>{children}</span>
      </div>
    </div>
  );
}

/** `kind`: "chat" for a private chat, which one agent answers; else what the app calls a group ("group", "channel"). */
export function ReadOnlyNote({ platform, kind }: { platform: string; kind: string }) {
  const app = platformName(platform);
  return (
    <Note of="app">
      Read-only here. This {kind} lives on {app}: write there, and {kind === "chat" ? "the agent answers" : "the agents answer"} there.
    </Note>
  );
}

/**
 * What stands where the box would be in a conversation nothing is written in: its agent deleted, its home a chat app or
 * a connected app, or neither, and the account is one that only looks.
 */
export function NothingWritten({ gone, elsewhere }: { gone: string | undefined; elsewhere: HeldOn | undefined }) {
  // A chat with an agent that was deleted: kept, and nothing more is written in it while no agent has the id.
  if (gone) {
    return (
      <Note of="deleted">
        Read-only. <span className="font-mono">{gone}</span> was deleted: this chat is kept to read, and nothing more can be written in it.
      </Note>
    );
  }
  if (elsewhere?.app) return <Note of="app">Read-only here. {elsewhere.app}, a connected app, started this chat: go on with it there.</Note>;
  if (elsewhere) return <ReadOnlyNote platform={elsewhere.platform} kind="chat" />;
  return <Note of="account">Read-only. Your account can look at chats and not write in them. An admin can change that.</Note>;
}
