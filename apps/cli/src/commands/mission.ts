import { clip, plural, hoursLimit, turnsSaid } from "@nouride/shared";
import type { MissionDeletedResponse, MissionDetailResponse, MissionListResponse, MissionResponse, Client } from "@nouride/cli-kit";
import { BOLD, DIM, GREEN, RED, RESET, say, usageError, YELLOW, emit, hasFlag, knownAction } from "@nouride/cli-kit";

/**
 * `nouride mission` — long work an agent finishes alone (0.8.0): what runs and what needs you, one mission in full, and
 * what a person says to one — stop it, pause it, let it go on, answer it, accept it, tell it something while it works (0.8.10) —
 * and an ended one opened again with what is missing, or deleted (0.8.13).
 * Starting one is a chat's or the dashboard's: a mission reports to a chat, and a terminal is not one.
 */
export async function mission(client: Client, args: string[]): Promise<void> {
  const [action, id, ...rest] = args;
  knownAction("mission", action, ["list", "show", "stop", "pause", "continue", "accept", "answer", "tell", "delete"]);

  if (action === "show") {
    if (!id) usageError("usage: nouride mission show <id>");
    const detail = await client.get<MissionDetailResponse>(`/missions/${encodeURIComponent(id)}`);
    emit(detail);
    const m = detail.mission;
    say(`${BOLD}${m.title ?? m.id}${RESET}${m.title ? ` · ${m.id}` : ""} · ${m.agentId} · ${statusOf(m)}`);
    say(`  Goal: ${m.goal}`);
    if (m.checks.length > 0) say(`  Checks: ${m.checks.join("; ")}`);
    say(`  ${DIM}${isDraft(m) ? limitsLine(m) : spentLine(m)}${RESET}`);
    // Minutes a pass: "checking" alone read as stuck (0.8.10).
    if (detail.reviewing) say(`  ${YELLOW}●${RESET} ${reviewingLine(detail.reviewing, Date.now())}`);
    if (detail.plan) {
      say();
      for (const [index, step] of detail.plan.steps.entries()) {
        const mark = step.state === "done" ? `${GREEN}✓${RESET}` : step.state === "active" ? `${YELLOW}●${RESET}` : step.state === "skipped" ? `${DIM}–${RESET}` : `${DIM}○${RESET}`;
        say(`  ${mark} ${index + 1}. ${step.text}${step.note ? ` ${DIM}(${step.note})${RESET}` : ""}`);
      }
    }
    if (detail.parked.length > 0) say(`\n  Parked approvals: ${detail.parked.map((request) => request.id).join(", ")} (nouride approvals)`);
    // The one it starts after: what holds it in the queue, or, that one not done, the two ways on.
    if (m.queuedFor) say(`\n  Queued: ${m.queuedFor}`);
    if (isDraft(m)) say(`\n  To start it: nouride mission accept ${m.id}; to drop it: nouride mission stop ${m.id}`);
    else if (m.status === "waiting" && m.waitKind === "paused") say(`\n  Paused by ${m.pausedBy ?? "someone"}. To go on: nouride mission continue ${m.id}`);
    else if (m.status === "waiting" && m.waitKind === "after") say(`\n  Not started: ${m.reason ?? "the one it was to start after did not end done"}. To start it anyway: nouride mission continue ${m.id}; to drop it: nouride mission stop ${m.id}`);
    else if (m.reason) say(`\n  ${m.status === "waiting" ? "Waiting for" : "Why"}: ${m.reason}`);
    if (m.report) say(`\n  Report: ${m.report}`);
    // Each by its path in its folder, and what became of it: sent to its chat, or held back for what its name says it holds.
    if (m.files.length > 0) say(`\n  Files:\n${m.files.map((file) => `    ${file.path}${file.send ? ` ${DIM}(sent to its chat)${RESET}` : file.held ? ` ${DIM}(held back: its name says it may hold credentials)${RESET}` : ""}`).join("\n")}`);
    // None from a daemon before 0.8.10: this binary's CLI talks to the old one until it restarts.
    const told = m.told ?? [];
    if (told.length > 0) {
      say(`\n  Told while it worked: ${told.length}`);
      for (const one of told.slice(-5)) say(`  ${one.read === undefined ? `${YELLOW}not read yet${RESET}` : `${DIM}read in turn ${one.read}${RESET}`} · ${one.by}: ${one.text}`);
    }
    if (detail.reopens) say(`\n  To open it again with what is still missing: nouride mission continue ${m.id} <what is missing>`);
    return say(`\n  ${DIM}Folder: ${m.workdir}${RESET}`);
  }

  // An ended mission gone (0.8.13): refused while it is open, or over work nobody committed in its folder without --force.
  if (action === "delete") {
    if (!id) usageError("usage: nouride mission delete <id> [--force]");
    const force = hasFlag(args, "--force");
    const deleted = await client.del<MissionDeletedResponse>(`/missions/${encodeURIComponent(id)}${force ? "?force=1" : ""}`);
    emit(deleted);
    return say(`${GREEN}✓${RESET} ${deleted.mission} deleted: its conversation (${deleted.turns} turn ${plural(deleted.turns, "record")}), checklist and own folder`);
  }

  // Words for it while it works (0.8.10): said back with where they went.
  if (action === "tell") {
    const words = rest.join(" ").trim();
    if (!id || !words) usageError("usage: nouride mission tell <id> <words>");
    const { mission: m, said } = await client.post<MissionResponse>(`/missions/${encodeURIComponent(id)}/tell`, { text: words });
    return say(`${GREEN}✓${RESET} ${m.id} · ${statusOf(m)}: ${said ?? "told"}`);
  }

  if (action === "stop" || action === "pause" || action === "continue" || action === "accept" || action === "answer") {
    if (!id) usageError(`usage: nouride mission ${action} <id>${action === "answer" ? " <answer>" : ""}`);
    if (action === "accept" && hasFlag(rest, "--outside")) {
      // Done outside its checks (0.8.7): the work landed another way; the note says where. Its checks are not run.
      const note = rest.filter((word) => word !== "--outside").join(" ").trim();
      if (!note) usageError('usage: nouride mission accept <id> --outside "<where it was done>"');
      const { mission: m } = await client.post<MissionResponse>(`/missions/${encodeURIComponent(id)}/accept`, { outside: note });
      return say(`${GREEN}✓${RESET} ${m.id} · ${statusOf(m)}: done outside its checks`);
    }
    const text = rest.join(" ").trim();
    if (action === "answer" && !text) usageError("usage: nouride mission answer <id> <answer>");
    const { mission: m, said } = await client.post<MissionResponse>(`/missions/${encodeURIComponent(id)}/${action}`, text ? { text } : {});
    // An answer to one that went on working says where it went, as a `tell` does.
    return say(`${GREEN}✓${RESET} ${m.id} · ${statusOf(m)}${said ? `: ${said}` : ""}`);
  }

  const all = hasFlag(args, "--all");
  const { missions } = await client.get<MissionListResponse>(all ? "/missions?limit=500&all=1" : "/missions");
  if (missions.length === 0) return say(`${DIM}no missions yet: an agent starts one when work needs it, or /mission <goal> in a chat${RESET}`);
  const drafts = missions.filter(isDraft);
  const open = missions.filter((m) => (m.seen === "needs_you" || m.seen === "working") && !isDraft(m));
  const ended = missions.filter((m) => m.seen === "done" || m.seen === "ended");
  const shown = all ? ended : ended.slice(0, RECENT_ENDED);
  if (open.length === 0) say(`${DIM}nothing running${RESET}`);
  for (const m of [...open, ...drafts, ...shown]) {
    const mark = isDraft(m) ? `${DIM}○${RESET}` : m.status === "waiting" && m.waitKind === "retry" ? `${YELLOW}⏳${RESET}` : m.seen === "needs_you" ? `${YELLOW}✋${RESET}` : m.seen === "working" ? `${YELLOW}●${RESET}` : m.seen === "done" ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`;
    // Its name; a daemon whose missions have none still says its goal's start.
    say(`${mark} ${BOLD}${m.title ?? clip(m.goal, 90)}${RESET}`);
    say(`    ${DIM}${m.id} · ${m.agentId} · ${statusOf(m)}${isDraft(m) ? "" : ` · turn ${m.turnsUsed}${m.shown?.turns === false ? "" : `/${m.limits.turns}`}`}${RESET}`);
  }
  const hidden = ended.length - shown.length;
  say();
  if (hidden > 0) say(`${DIM}${hidden} older not shown · nouride mission --all${RESET}`);
  say(`${DIM}nouride mission show <id> · stop|pause|continue|accept <id> · answer <id> <answer> · tell <id> <words> · delete <id>${RESET}`);
}

const RECENT_ENDED = 5;

/** The reviewer at work, in a line: which pass, and how long it has looked. */
function reviewingLine(reviewing: { pass: number; of: number; since: number }, now: number): string {
  const minutes = Math.max(0, Math.round((now - reviewing.since) / 60_000));
  return `The reviewer is looking: pass ${reviewing.pass} of ${reviewing.of}, ${minutes}m so far`;
}

/** What it has spent of its limits. */
function spentLine(m: MissionDetailResponse["mission"]): string {
  // With a coding CLI's turn at work, what it has spent so far, said as the estimate it is; a daemon that sends none, its count.
  const running = m.shown?.running ?? 0;
  const spent = running > 0 ? `about ${millions(m.tokensUsed + running)} of ${millions(m.limits.tokens)} tokens so far (an estimate while its turn is at work)` : `${millions(m.tokensUsed)} of ${millions(m.limits.tokens)} tokens`;
  // A coding CLI's mission is held to no turn limit, and "of at most 100" beside its one turn read as one it had.
  return `${turnsSaid(m, m.shown?.turns ?? true)} · ${hours(m.workedMs)} of ${hoursLimit(m.limits.hours)} · ${spent}`;
}

/** A draft's limits, as its page says them: "turn 1 of at most 250" read as one that had begun. */
function limitsLine(m: MissionDetailResponse["mission"]): string {
  const turns = m.shown?.turns === false ? "" : `, ${m.limits.turns} ${plural(m.limits.turns, "turn")}`;
  return `It asks whether to go on after ${hoursLimit(m.limits.hours)} of work${turns} or ${millions(m.limits.tokens)} tokens, whichever comes first.`;
}

/** Not started yet: it waits for its start, and nothing is asked of anybody. */
function isDraft(m: Standing): boolean {
  return m.status === "waiting" && m.waitKind === "accept" && m.startedAt === null;
}

type Standing = { status: string; waitKind: string | null; startedAt: number | null };

function statusOf(m: Standing): string {
  // "needs you (accept)" read as a result to accept.
  if (isDraft(m)) return "draft, not started";
  if (m.status === "waiting" && m.waitKind === "paused") return "paused";
  // Held up for its model: it tries again by itself, and nothing is asked of anybody.
  if (m.status === "waiting" && m.waitKind === "retry") return "held up, tries again by itself";
  return m.status === "waiting" ? `needs you (${m.waitKind ?? "?"})` : m.status;
}

function hours(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}

function millions(tokens: number): string {
  return tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${Math.round(tokens / 1000)}k`;
}
