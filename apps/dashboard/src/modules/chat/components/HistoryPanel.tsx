/**
 * One agent's History, from its chat's header: only that agent's conversations — the dashboard's, its private chats on
 * Telegram, Discord or WhatsApp, and those a connected app began, each saying where it is from — newest first, under the
 * day they belong to, and searchable by their names and by what was first asked in them. A drawer from the left of the
 * conversation (`Drawer`), the work notes' twin on the other side, at every width.
 *
 * A private chat on a chat app opens read-only here, and so does a connected app's: each is answered there.
 *
 * Each row has a menu at its end (`HistoryRowMenu`), but for an account that only looks. Pin puts the row first, under Pinned, and
 * no longer under its day: the reader's own pins, whatever page of the list each is on. Rename puts a field in the row's place
 * (`NameForm`), and a name given there stays until it is changed or emptied, whatever the agent would have called the
 * conversation. Delete is asked as the conversation's own bar asks it (`DELETE_CONVERSATION`), and is here too since a
 * row is where one is looked for, not only the conversation open on screen.
 *
 * The reader's own conversations with the agent. An admin can read everyone's too, set apart by person, or one
 * person's (`useWhose`), picked beside the search: the same choice as on the chat list.
 */

import { useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Loader2, Monitor, Plus } from "lucide-react";
import type { ChatListPayload, SessionSummary } from "@nouride/wire";
import { ConversationRow, ListHeading } from "@/commons/components/chat/ConversationRow";
import { PlatformTag } from "@/commons/components/chat/PlatformBadge";
import { PeopleFilter } from "@/commons/components/people/PeopleFilter";
import { useConfirm } from "@/commons/components/ui/confirm";
import { Drawer, DrawerHead } from "@/commons/components/ui/Drawer";
import { useToast } from "@/commons/components/ui/toast";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { useDebounced } from "@/commons/hooks/use-debounced";
import { useWhose } from "@/commons/hooks/use-whose";
import { api } from "@/commons/lib/api";
import { forgetBox } from "@/commons/lib/chat-box";
import { forgetChat } from "@/commons/lib/device-copy";
import { onDashboard, platformName } from "@/commons/lib/platform";
import { canWrite, useMe, useWho } from "@/commons/lib/session";
import { shortWhen } from "@/commons/lib/when";
import { AUTOMATIC_NAME, useRename } from "../hooks/use-rename";
import { DELETE_CONVERSATION, groupByDate, groupByPerson, ownConversations } from "../lib/history";
import { usePinConversation } from "../hooks/use-pin-conversation";
import { EVERYONE_WORDS } from "./EveryoneList";
import { HistoryRowMenu } from "./HistoryRowMenu";
import { NameForm } from "./NameForm";

const PAGE = 50;

/** Where a conversation is from, on its row's second line. */
function from(session: SessionSummary): string {
  if (session.app) return "Started by a connected app";
  return onDashboard(session.gatewayId) ? "On the dashboard" : `A private chat on ${platformName(session.gatewayId)}`;
}

export function HistoryPanel({
  open,
  onClose,
  agentId,
  agentName,
  gone,
  current,
  list,
}: {
  open: boolean;
  onClose: () => void;
  agentId: string;
  agentName: string;
  /** The agent was deleted: its conversations are listed to read, and no new one is offered. */
  gone?: boolean;
  /** The conversation on screen, marked in the list. */
  current: string | undefined;
  list: ChatListPayload | undefined;
}) {
  const label = `${agentName}'s conversations`;
  return (
    // Its list is read when it is first opened, not with every conversation on screen.
    <Drawer open={open} onClose={onClose} side="left" label={label} lazy>
      <DrawerHead title={label} closeLabel="Close History" onClose={onClose} />
      <HistoryBody agentId={agentId} agentName={agentName} gone={Boolean(gone)} current={current} list={list} onClose={onClose} />
    </Drawer>
  );
}

function HistoryBody({ agentId, agentName, gone, current, list, onClose }: { agentId: string; agentName: string; gone: boolean; current: string | undefined; list: ChatListPayload | undefined; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const term = useDebounced(search, 250);
  const { whose, setWhose, canPick } = useWhose("chat");
  const sessions = useInfiniteQuery({
    queryKey: ["sessions", "agent", agentId, whose, term],
    queryFn: ({ pageParam }) => api.sessions({ agent: agentId, whose, limit: PAGE, ...(term ? { q: term } : {}), ...(pageParam ? { before: pageParam } : {}) }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextBefore ?? undefined,
  });
  const pinned = sessions.data?.pages[0]?.pinned ?? [];
  const pinnedIds = new Set(pinned.map((session) => session.id));
  const own = ownConversations((sessions.data?.pages ?? []).flatMap((page) => page.sessions), list).filter((session) => !pinnedIds.has(session.id));
  // Under the day each belongs to; everyone's under the person each is with.
  const groups = [
    ...(pinned.length > 0 ? [{ key: "pinned", label: "Pinned", sessions: pinned }] : []),
    ...(whose !== "mine" ? groupByPerson(own, EVERYONE_WORDS) : groupByDate(own).map((group) => ({ ...group, key: group.label }))),
  ];
  const { ask, dialog } = useConfirm();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const who = useWho();
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSession(id),
    onSuccess: (_, id) => {
      forgetBox(who, { sessionId: id });
      forgetChat({ sessionId: id });
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
      // The one on screen leaves it, where its bar's Delete goes (`useOpenChat`).
      if (id === current) void navigate({ to: "/chat" });
    },
    onError: (error: unknown) => toast.error("Could not delete the conversation", error),
  });
  /** The row whose name is being changed, and the one whose menu takes the focus back once its form has gone. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const focusBack = useRef<string | null>(null);
  /** Its own row's field only: a rename that answers late leaves the one opened since, with what is typed in it. */
  const doneRenaming = (id: string) => {
    if (renaming !== id) return;
    focusBack.current = id;
    setRenaming(null);
  };
  const rename = useRename((_title, id) => doneRenaming(id));
  const pin = usePinConversation();
  const writes = canWrite(useMe().data ?? null);

  return (
    <>
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pb-2">
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Search chats" label={`Search ${agentName}'s conversations`} className="w-full min-w-0 flex-1" />
          {canPick ? <PeopleFilter value={whose} onChange={setWhose} /> : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
        {sessions.isPending ? (
          <div className="px-2 py-1">
            <ListLoading count={3} />
          </div>
        ) : groups.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-base-content/65">
            {term ? `Nothing matches “${term}”. Only each conversation's name and what was first asked in it are searched.` : `No conversations with ${agentName} yet.`}
          </p>
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <ListHeading className="sticky top-0 z-10 bg-base-100 pt-2">{group.label}</ListHeading>
              {group.sessions.map((session) => {
                const local = onDashboard(session.gatewayId);
                const name = session.title?.trim() || "A conversation";
                if (session.id === renaming) {
                  return (
                    <div key={session.id} className="flex min-h-16 items-center rounded-2xl bg-base-content/[0.04] px-2" data-renaming="">
                      <NameForm label="The conversation's name" name={session.title?.trim() ?? ""} placeholder={AUTOMATIC_NAME} saving={rename.isPending && rename.variables.id === session.id} onSave={(title) => rename.mutate({ id: session.id, title })} onClose={() => doneRenaming(session.id)} className="flex-1" />
                    </div>
                  );
                }
                return (
                  <ConversationRow
                    key={session.id}
                    // The one open now goes nowhere when picked: the list is put away, as a move to another puts it away.
                    link={{ to: "/chat/$sessionId", params: { sessionId: session.id }, ...(session.id === current ? { onClick: onClose } : {}) }}
                    name={name}
                    tag={local ? undefined : <PlatformTag platform={session.gatewayId} size="row">{session.app}</PlatformTag>}
                    time={shortWhen(session.updatedAt)}
                    line={
                      session.running ? (
                        "Working"
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {local ? <Monitor size={12} aria-hidden="true" /> : null}
                          {from(session)}
                        </span>
                      )
                    }
                    tone={session.running ? "working" : "said"}
                    current={session.id === current}
                    menu={!writes ? undefined : (
                      <HistoryRowMenu
                        name={name}
                        pinned={pinnedIds.has(session.id)}
                        deleting={remove.isPending}
                        onPin={(pinned) => pin.mutate({ id: session.id, pinned })}
                        onRename={() => setRenaming(session.id)}
                        onDelete={async () => {
                          if (await ask(DELETE_CONVERSATION)) remove.mutate(session.id);
                        }}
                        onButton={(button) => {
                          if (!button || focusBack.current !== session.id) return;
                          focusBack.current = null;
                          button.focus({ preventScroll: true });
                        }}
                      />
                    )}
                  />
                );
              })}
            </section>
          ))
        )}
        {sessions.hasNextPage ? (
          <button type="button" className="btn btn-ghost btn-sm mt-1 w-full rounded-xl text-xs" disabled={sessions.isFetchingNextPage} onClick={() => void sessions.fetchNextPage()}>
            {sessions.isFetchingNextPage ? <Loader2 size={12} className="animate-spin" /> : null}
            Older conversations
          </button>
        ) : null}
      </div>
      {gone || !writes ? null : (
        <div className="shrink-0 border-t border-base-content/[0.06] p-3">
          <Link to="/chat" search={{ agent: agentId }} onClick={onClose} className="btn btn-primary h-11 w-full rounded-[14px]">
            <Plus size={16} aria-hidden="true" /> New chat with {agentName}
          </Link>
        </div>
      )}
      {dialog}
    </>
  );
}
