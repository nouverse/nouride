/**
 * A mission's notice into its chat, in the one form that chat takes.
 *
 * A card that opens the mission's page (`cards.ts`), where that opens from there: in the dashboard's own chat, and in a
 * chat app a link of the dashboard may go into (`web/links.ts`). The notice in words, answered with typed commands
 * (`notices.ts`), where it does not. Either way the dashboard's conversation keeps the card, since whoever reads it
 * there can open the page; and the agent reads the notice back in words, with the id its tools take.
 */

import type { MessageButton, MessageLink, PressAnswer } from "@nouride/shared";
import { cardKept, cardText, type Card } from "./cards.ts";
import type { MissionsDeps, Said } from "./deps.ts";
import type { Mission } from "./types.ts";

/** One notice in its two forms. */
export interface Notice {
  typed: string;
  card: Card;
}

type Opens = Pick<MissionsDeps, "pageOf">;

/** Whether the mission's page opens from its chat: its brief, its report and its files are read there, and not sent. */
export function pageOpens(deps: Opens, mission: Parameters<NonNullable<MissionsDeps["pageOf"]>>[0]): boolean {
  return (deps.pageOf?.(mission) ?? null) !== null;
}

/**
 * How a person starts or drops a draft from the chat its notice is in: with the buttons under it, in their own words
 * where that chat draws none, or on the page its card opens, which is how the dashboard's own chat has it.
 */
export type DraftAnswered = "buttons" | "reply" | "page";

export function draftAnswered(deps: Opens & Pick<MissionsDeps, "drawsButtons">, mission: Parameters<NonNullable<MissionsDeps["pageOf"]>>[0] & Pick<Mission, "agentId">): DraftAnswered {
  const page = deps.pageOf?.(mission) ?? null;
  if (page && !page.link) return "page";
  return deps.drawsButtons?.(mission) === false ? "reply" : "buttons";
}

/** The page, as a message opens it: nothing in the dashboard's own chat, which draws the card with its own way in. */
export function openLink(link: string | undefined): MessageLink[] {
  return link ? [{ label: "Open page", url: link }] : [];
}

/** A notice as its chat is sent it, with `buttons` for what can be tapped there. */
export function saidIn(deps: Opens, mission: Mission, notice: Notice, buttons: readonly MessageButton[] = []): Said {
  const { sign: _sign, answer, ...card } = notice.card;
  const page = deps.pageOf?.(mission) ?? null;
  const words = (carried: boolean): string => (page ? cardText(notice.card, answer?.(carried)) : carried ? `${notice.typed}\nOr tap a button below.` : notice.typed);
  return {
    text: words(false),
    card,
    ...(buttons.length > 0 ? { buttons: [...buttons], buttoned: words(true) } : {}),
    ...(page ? { kept: cardKept(mission, notice.card) } : {}),
    ...(page?.link ? { link: page.link } : {}),
  };
}

export function tellNotice(deps: Opens & Pick<MissionsDeps, "tell">, mission: Mission, notice: Notice, buttons?: readonly MessageButton[]): Promise<void> {
  const { text, ...how } = saidIn(deps, mission, notice, buttons);
  return deps.tell(mission, text, how);
}

/** What a press leaves in place of the notice its button was on: the card as it stands now, still opening the page; or a line, where there was none. */
export function settledIn(page: { link?: string } | null, line: string, card: Pick<Card, "sign" | "title" | "state" | "words">): Pick<PressAnswer, "settled" | "links"> {
  return page ? { settled: cardText(card), links: openLink(page.link) } : { settled: line };
}
