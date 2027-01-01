/**
 * A notice when a mission ends or needs the reader, on whatever page of the dashboard is open but its own: a toast with
 * its name, its agent, Open and Dismiss (above the tab bar on a phone, where every toast stands), and the browser's own
 * notification when the dashboard's tab is not in front, once the reader allowed it from Work's button
 * (`NotifyButton`). Never asked on load: a browser's question on the first visit is a question nobody chose.
 *
 * Read from the list the menu's count already reads (`MOVING_MISSIONS`), so it costs no request of its own. What was
 * announced is kept in this browser (`mission-notices.ts` decides what is new), so a reload, or a second tab opened
 * later, says nothing twice.
 */

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter, type AnyRouter } from "@tanstack/react-router";
import type { MissionView } from "@nouride/wire";
import { paneOf } from "@/commons/components/pane/address";
import { useToast } from "@/commons/components/ui/toast";
import { api } from "@/commons/lib/api";
import { missionName } from "@/commons/lib/mission-name";
import { newNotices, noticeWords, type Announced, type Kept } from "@/commons/lib/mission-notices";
import { notifyThroughWorker, onNotificationTap } from "@/commons/lib/shell-worker";
import { useCopyShown } from "./use-from-device";
import { MOVING_MISSIONS } from "./use-needs-you";

const KEY = "nouride.mission-notices";

function keptHere(): Kept | null {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Kept) : null;
  } catch {
    return null;
  }
}

function keep(kept: Kept): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // A browser that keeps nothing (a private window full) announces again after a reload; nothing else is lost.
  }
}

/** The browser's own notification, where it was allowed and the dashboard's tab is behind another. */
function notifyBrowser(title: string, body: string, tag: string, page: string, open: () => void): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || document.visibilityState === "visible") return;
  let shown: Notification;
  try {
    shown = new Notification(title, { body, tag });
  } catch {
    // Chrome on Android makes none from a page, only from a service worker. Its refusal, thrown out of an effect that
    // stands on every page, put the whole dashboard on its error page.
    void notifyThroughWorker(title, { body, tag }, page).catch(() => undefined);
    return;
  }
  shown.onclick = () => {
    window.focus();
    open();
    shown.close();
  };
}

/**
 * Whether the reader has this mission's page open, alone or in the pane beside a chat: how it stands is there already.
 * A toast over it said "Open", which led nowhere, and on a phone it covered the answer to what they had just asked.
 */
function onItsPage(router: AnyRouter, mission: MissionView): boolean {
  const { pathname, search } = router.state.location as { pathname: string; search: { pane?: unknown } };
  const beside = paneOf(typeof search.pane === "string" ? search.pane : undefined);
  const open = /^\/missions\/([^/]+)/.exec(pathname)?.[1] ?? (beside?.kind === "mission" ? beside.id : undefined);
  // An address may hold the short form of an id.
  return open !== undefined && mission.id.startsWith(open);
}

export function useMissionNotices(): void {
  // Read on its timer with the tab behind another too, which is when the browser's notification is for: the list is
  // otherwise read only while the tab is in front: a mission that ended behind it was said nothing of until it came back.
  const missions = useQuery({ queryKey: MOVING_MISSIONS, queryFn: () => api.missions(), refetchInterval: 15_000, refetchIntervalInBackground: true, retry: false });
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, staleTime: 30_000 });
  const toast = useToast();
  const navigate = useNavigate();
  const router = useRouter();
  // How they stood when this device last read them was said then, or is no news now.
  const old = useCopyShown([MOVING_MISSIONS]) !== null;
  const list = old ? undefined : missions.data?.missions;
  const agents = status.data?.agents;

  useEffect(() => onNotificationTap((page) => void router.navigate({ to: page as "/" })), [router]);

  useEffect(() => {
    // Once the agents' names are read too, or known not to be: a notice says whose mission it is.
    if (!list || status.isPending) return;
    const { announce, kept } = newNotices(list, keptHere());
    keep(kept);
    const nameOf = (id: string) => agents?.find((agent) => agent.id === id)?.displayName || id;
    for (const { mission, as } of announce) say(mission, as, nameOf(mission.agentId));
    function say(mission: MissionView, as: Announced, agent: string): void {
      const words = noticeWords(mission, as, agent);
      const open = () => void navigate({ to: "/missions/$missionId", params: { missionId: mission.id } });
      if (!onItsPage(router, mission)) toast.show({ message: missionName(mission), detail: words.line, duration: 0, notice: { pose: words.pose, label: words.label, tone: words.tone }, action: { label: "Open", onPress: open } });
      notifyBrowser(`${words.label}: ${missionName(mission)}`, words.line, `${mission.id}:${as}`, `/missions/${mission.id}`, open);
    }
    // Read again when the names change, which announces nothing again: what was said is kept before it is said.
  }, [list, agents, status.isPending, toast, navigate, router]);
}
