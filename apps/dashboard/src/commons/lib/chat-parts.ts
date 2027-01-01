/**
 * What a page of Chats is drawn from: each of the daemon's answers by its name, where the page looks for it (its
 * query's key) and where it is read. One table for what this device keeps of them (`device-copy.ts`) and for the one
 * request that brings them as the page opens (`chat-open.ts`; the daemon has the same names in `routes/chat-open.ts`).
 */

import type { QueryKey } from "@tanstack/react-query";
import { control } from "./api.client";

/** A conversation as its page names it: one agent's by its session, a room by its chat. */
export interface ChatPlace {
  sessionId?: string | undefined;
  roomChatId?: string | undefined;
}

/** An answer read each time and never kept: who is signed in, or what goes on at this moment. */
export interface AskedPart {
  name: string;
  path: string;
}

export interface Part extends AskedPart {
  key: QueryKey;
  /** Its route refuses anybody who only reads, and no page of theirs asks. */
  operators?: true;
}

/** What is drawn around a conversation: the list of chats, the agents, and what the menu counts. */
export const AROUND: readonly Part[] = [
  { name: "status", key: ["status"], path: `${control}/status` },
  { name: "chats", key: ["chat-list", "mine"], path: `${control}/chat-list` },
  { name: "approvals", key: ["approvals"], path: `${control}/approvals` },
  { name: "access", key: ["access"], path: `${control}/access` },
  { name: "gateways", key: ["gateways"], path: `${control}/gateways` },
  { name: "drafts", key: ["skill-drafts"], path: `${control}/skills/drafts` },
  { name: "steps", key: ["automations", "waiting"], path: `${control}/automations/waiting` },
  { name: "missions", key: ["missions", "home"], path: `${control}/missions` },
  { name: "proposals", key: ["memory-proposals"], path: `${control}/memory/proposals`, operators: true },
  { name: "knowledge", key: ["knowledge"], path: `${control}/knowledge`, operators: true },
  { name: "health", key: ["health"], path: "/api/health" },
  { name: "commands", key: ["commands"], path: `${control}/commands` },
];

/** What the layout asks before all of it. */
export const WHO: readonly AskedPart[] = [
  { name: "me", path: `${control}/auth/me` },
  { name: "setup", path: `${control}/setup/state` },
];

export const transcriptKey = ({ sessionId, roomChatId }: ChatPlace): QueryKey => (roomChatId ? ["transcript", "room", roomChatId] : ["transcript", sessionId]);

/** What a conversation is drawn from, its transcript first: the newest of its turns, their steps folded (`older-turns.ts`). */
export function partsOf(place: ChatPlace): readonly [Part, ...Part[]] {
  const key = transcriptKey(place);
  if (place.roomChatId) {
    const id = encodeURIComponent(place.roomChatId);
    return [
      { name: "transcript", key, path: `${control}/rooms/${id}/turns?limit=30&steps=fold` },
      { name: "room", key: ["rooms", place.roomChatId], path: `${control}/rooms/${id}` },
      { name: "pins", key: ["rooms", place.roomChatId, "pins"], path: `${control}/rooms/${id}/pins` },
    ];
  }
  const id = encodeURIComponent(place.sessionId ?? "");
  return [
    { name: "transcript", key, path: `${control}/sessions/${id}/turns?limit=30&steps=fold` },
    { name: "notes", key: ["notes", place.sessionId], path: `${control}/sessions/${id}/notes` },
    { name: "choices", key: ["chat-choices", place.sessionId], path: `${control}/chat/choices?session=${id}` },
    { name: "artifact", key: ["active-artifact", place.sessionId], path: `${control}/sessions/${id}/artifact` },
  ];
}

/** All that a conversation's page asks of it, its transcript first. Not kept: what goes on there now, as its first look asks it, and the automations that report to a room. */
export function askedOf(place: ChatPlace): readonly AskedPart[] {
  const { sessionId, roomChatId } = place;
  if (roomChatId) return [...partsOf(place), { name: "live", path: `${control}/rooms/${encodeURIComponent(roomChatId)}/live` }, { name: "automations", path: `${control}/automations` }];
  return sessionId ? [...partsOf(place), { name: "live", path: `${control}/sessions/${encodeURIComponent(sessionId)}/live?after=0` }] : [];
}

/** The conversation a transcript's key is of. */
export function placeOf(key: QueryKey): ChatPlace | null {
  if (key[0] !== "transcript") return null;
  const [, first, second] = key;
  if (first === "room") return typeof second === "string" ? { roomChatId: second } : null;
  return typeof first === "string" ? { sessionId: first } : null;
}

/** What an address of Chats opens, by itself: nothing for one that names no conversation; null for any other page. */
export function placeAt(pathname: string): ChatPlace | null {
  const parts = /^\/dashboard\/chat(?:\/([^/]+))?(?:\/([^/]+))?(?:\/[^/]+)?\/?$/.exec(pathname);
  if (!parts) return null;
  const [, first, second] = parts;
  try {
    if (first && !second) return { sessionId: decodeURIComponent(first) };
    return first === "room" && second ? { roomChatId: decodeURIComponent(second) } : {};
  } catch {
    return {};
  }
}
