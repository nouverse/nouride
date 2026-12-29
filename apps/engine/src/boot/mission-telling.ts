/**
 * What the missions say in the chats they report to, bound to the daemon's parts: the notifier sends it, with its buttons
 * where the chat draws them and the page it opens, and the dashboard's conversation keeps it, drawn there as a card and
 * read back by the mission's agent with the next message in that chat (`ChatEventStore.toldByMissions`). And the agent
 * its person talks with there is woken, to say how it stands in its own words.
 */

import { createLogger } from "@nouride/shared";
import type { Notifier } from "@/commons/notify.ts";
import { missionNotice, type ChatEventsPort } from "@/modules/chat-events/chat-events.store.ts";
import { LOCAL_GATEWAY_ID } from "@/modules/gateways/local.ts";
import type { PressOwner } from "@/modules/gateways/presses.ts";
import { asksOf, noLongerAsked } from "@/modules/missions/asked-messages.ts";
import type { MissionsDeps, Said } from "@/modules/missions/deps.ts";
import type { DraftCardsPort } from "@/modules/missions/draft-cards.store.ts";
import { DraftNotices } from "@/modules/missions/draft-notices.ts";
import { ProgressLines } from "@/modules/missions/progress-line.ts";
import { openLink } from "@/modules/missions/telling.ts";
import type { Mission } from "@/modules/missions/types.ts";
import type { Pipeline } from "@/modules/pipeline/index.ts";
import type { LinkFor } from "@/modules/web/links.ts";

const log = createLogger("missions");

interface Where {
  gatewayId: string;
  chatId: string;
}

export interface MissionTellingParts {
  notifier: Pick<Notifier, "ask" | "edit" | "settle" | "fitsOne" | "drawsButtons">;
  chatEvents: Pick<ChatEventsPort, "record">;
  /** Which messages in a chat are a draft's, or ask something. */
  cards: DraftCardsPort;
  /** The chat a mission reports to, on the connection it is heard on there (`heardOn`). */
  reportsTo: (mission: Pick<Mission, "agentId" | "gatewayId" | "chatId">) => Where;
  /** Dashboard links for a chat (`web/links.ts`). Absent: none goes anywhere. */
  linkFor?: LinkFor | undefined;
  /** An agent woken in a chat once it is free there (`WakeUps.wakeForMission`). */
  wake: Pipeline["wakeForMission"];
}

export interface MissionTelling extends Required<Pick<MissionsDeps, "tell" | "tellDraft" | "draftOver" | "drawsButtons" | "progress" | "pageOf" | "word">> {
  /** Its progress message, kept to be rewritten where it stands, let go: the mission ended. */
  forget: (missionId: string) => void;
  /** The mission changed: its messages that ask what is no longer asked say so, and their buttons go. */
  moved: (mission: Mission) => void;
  /** Who answers a press on one of its messages: that message is rewritten by the answer to the press, and by nothing else. */
  answering: (presses: readonly PressOwner[]) => PressOwner[];
}

const wordsOf = (said: Said, buttons: boolean): string => (buttons ? (said.buttoned ?? said.text) : said.text);

export function missionTelling({ notifier, chatEvents, cards, reportsTo, linkFor, wake }: MissionTellingParts): MissionTelling {
  const send = (to: Where, said: Said) => notifier.ask(to, (buttons) => wordsOf(said, buttons), said.buttons ?? [], { links: openLink(said.link) });
  /** Kept with its mission and its agent. A progress line says it is one: only a mission's newest is read back. */
  const keep = (mission: Mission, said: Said, progress = false): void => {
    chatEvents.record(missionNotice(mission, said.kept ?? said.text, { progress, card: said.card }));
  };
  /** Each open mission's progress message, rewritten in place where its chat can edit. */
  const progressed = new ProgressLines({
    send: async (to, text) => (await send(to, { text }))?.ids.at(-1),
    edit: (to, messageId, text) => notifier.edit(to, messageId, text),
  });
  /** Each draft's one notice: rewritten in place when it changes or is over, where its chat can and the text is still one message. */
  const drafts = new DraftNotices({
    ask: send,
    // Not one grown past a single message: an edit cuts what does not fit, where a send parts it.
    rewrite: async (to, messageId, said, buttons) => {
      const text = wordsOf(said, buttons);
      return notifier.fitsOne(to, text) && (await notifier.settle(to, messageId, text, said.buttons ?? [], openLink(said.link)));
    },
  }, cards);
  let pressedOn: string | undefined;
  const pageOf: MissionTelling["pageOf"] = (mission) => {
    // Its starter is who a DM's link is for: the person it reports to. The dashboard's own chat needs no address: it is
    // where the page is.
    if (mission.gatewayId === LOCAL_GATEWAY_ID) return {};
    const link = linkFor?.({ gatewayId: mission.gatewayId, chatId: mission.chatId, senderId: mission.startedBy }, { kind: "mission", id: mission.id });
    return link ? { link } : null;
  };
  return {
    // Where the chat is the dashboard's, nothing waits on what is sent: the conversation's events are what it shows.
    tell: async (mission, text, how) => {
      const said: Said = { ...how, text };
      const asks = asksOf(said.buttons);
      if (asks) await drafts.asked(mission.id, reportsTo(mission), said, asks);
      else await send(reportsTo(mission), said);
      keep(mission, said);
    },
    tellDraft: async (mission, whole, line) => {
      if (line === null) await drafts.made(mission.id, reportsTo(mission), whole);
      else await drafts.changed(mission.id, reportsTo(mission), whole, line);
      // The dashboard's conversation keeps the draft whole once, and each change as its line.
      keep(mission, line ?? whole);
    },
    draftOver: async (mission, said, { on, alone }) => {
      const shown = await drafts.over(mission.id, said, on);
      if (!alone) return;
      if (!shown) await send(reportsTo(mission), said);
      keep(mission, said);
    },
    drawsButtons: (mission) => notifier.drawsButtons({ gatewayId: reportsTo(mission).gatewayId }),
    progress: async (mission, text) => {
      await progressed.say(mission.id, reportsTo(mission), text);
      keep(mission, { text }, true);
    },
    // Its own agent says it where that speaks there on a connection of its own; else the one that gave it the work, whose
    // chat with the person it is.
    word: (mission, made) => {
      const at = reportsTo(mission);
      const agentId = at.gatewayId === mission.gatewayId && mission.byAgent ? mission.byAgent : mission.agentId;
      wake({ agentId, ...at }, mission.agentId, () => made(agentId));
    },
    pageOf,
    forget: (missionId) => progressed.forget(missionId),
    moved: (mission) => void drafts.answered(mission.id, (asks) => noLongerAsked({ pageOf }, mission, asks), pressedOn).catch((err: unknown) => log.warn("a mission's question could not be settled in its chat", { mission: mission.id, error: String(err) })),
    answering: (presses) =>
      presses.map((one) => ({
        owns: (data) => one.owns(data),
        press: (press) => {
          pressedOn = press.messageId;
          try {
            return one.press(press);
          } finally {
            pressedOn = undefined;
          }
        },
      })),
  };
}
