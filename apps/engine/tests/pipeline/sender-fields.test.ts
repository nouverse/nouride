/**
 * Who a request's model is told it answers (`sender-fields.ts`): one helper for a turn's request, `/prompt`'s rendering
 * and a side question, which each gathered these fields or, the side question, none.
 */

import { expect, test } from "bun:test";
import { findPerson } from "@/modules/people/match.ts";
import { senderFields } from "@/modules/pipeline/sender-fields.ts";
import type { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { envelope } from "../helpers.ts";

const PEOPLE = [{ key: "gading", ids: ["telegram:user-1"], name: "Gading", notes: "Call him Ding." }];
const ctxWith = (people: typeof PEOPLE) =>
  ({ deps: { config: { people } }, personFor: (from: Parameters<typeof findPerson>[1]) => findPerson(people as never, from) }) as unknown as Pick<TurnContext, "personFor" | "deps">;

test("a matched person is told with their notes, a DM included, and that the install names people", () => {
  expect(senderFields(ctxWith(PEOPLE), envelope({ senderName: "whoever" }))).toEqual({ person: { name: "Gading", notes: "Call him Ding." }, peopleConfigured: true });
});

test("an unverified display name is a room's alone; a verified one is told one-to-one too; no name, no field", () => {
  const none = ctxWith([]);
  expect(senderFields(none, envelope({ senderName: "Mallory" }))).toEqual({});
  expect(senderFields(none, envelope({ senderName: "Mallory", chatType: "group" }))).toEqual({ senderName: "Mallory" });
  expect(senderFields(none, envelope({ senderName: "gading", senderVerified: true }))).toEqual({ senderName: "gading", senderVerified: true });
  expect(senderFields(none, envelope({ chatType: "group", senderName: "" }))).toEqual({});
});

test("a turn made for somebody else's sake names that person, not the envelope's sender: a mission answers who started it", () => {
  const systems = envelope({ senderId: "nouride-mission", senderName: "" });
  const starter = envelope({ senderId: "user-1" });
  expect(senderFields(ctxWith(PEOPLE), systems).person).toBeUndefined();
  expect(senderFields(ctxWith(PEOPLE), systems, starter).person?.name).toBe("Gading");
});

test("an app's message names the app beside the person it was connected for", () => {
  const app = envelope({ gatewayId: "web:app", senderId: "telegram:user-1", senderName: "Gading", app: { name: "Zed" } });
  expect(senderFields(ctxWith(PEOPLE), app)).toEqual({ person: { name: "Gading", notes: "Call him Ding." }, peopleConfigured: true, app: "Zed" });
  expect(senderFields(ctxWith(PEOPLE), envelope())).not.toHaveProperty("app");
});
