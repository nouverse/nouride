/**
 * The schema manifest — every version this build knows how to apply.
 *
 * The baseline, `069_baseline.sql`: the schema 0.8.0 left, every migration up to 69 in one file. Folded on 2026-10-26
 * by `scripts/squash-migrations.ts` from the chain 0.8.0 had — `068_baseline.sql` (032 to 068, folded on 2026-10-24
 * and compared with a live box's 0.7.28 database as well) and `069_missions_automations.sql`, 0.8.0's additions — and
 * proved to give the same `sqlite_master` as that chain, every row byte for byte. Reading the schema is reading one
 * file, and nothing in this build converts rows an older one wrote.
 *
 * The SQL is *imported as text*, not read from disk. `bun build --compile` produces one executable
 * with no `migrations/` directory beside it, and an earlier version of this listed the directory at
 * runtime. In a compiled binary that scan found nothing, so `migrate()` saw zero pending migrations
 * on a database at `user_version = 0`, logged "schema up to date", and the daemon died on its first
 * query with `no such table: sender_access`. Fail-open and silent: the shape where a check reports
 * success because it could not find anything to check.
 *
 * A hard-coded list cannot be empty, so that failure is gone by construction. Adding a migration
 * means adding a line here, and forgetting is caught by `migrations.test.ts`, which compares this
 * list against the directory.
 *
 * **A migration's comments are frozen with it.** The fingerprint hashes the file as written, so a corrected
 * comment in one already applied makes every upgrading install refuse to start (`schema-fingerprint.test.ts` pins
 * the shipped values, and the baseline's bytes). A stale comment is corrected where the table's code lives.
 *
 * ## What the squash costs, and why it was affordable
 *
 * **A database below 69 can no longer be brought here by this build.** The steps are gone. That is affordable
 * because this version starts only on data 0.8.0 has run on (`boot/upgrade-floor.ts`), and 0.8.0 brought every
 * database to 69 on that run — so a database below it is refused, "install 0.8.0 first" (`db/index.ts`), as is a
 * snapshot restored from before it (`nouride db restore`). Each squash before was affordable the same way: into
 * `032_baseline.sql` on 2026-09-09, when the only two installs were both at 32, and into `068_baseline.sql` on
 * 2026-10-24, when 0.8.0 started only on data 0.7.28 had brought to 68.
 *
 * ## Why the baseline keeps the version it replaces, and the fingerprint
 *
 * It is `069_baseline.sql`, not `001_`. Version numbers are the only thing deciding what a database still needs: a
 * baseline numbered 1 would leave every install already at 69 with nothing pending forever, so `070_something.sql`
 * would never reach them. And a database at 69 holds the fingerprint the chain gave it, so the baseline states that
 * fingerprint instead of hashing its own text (`schemaFingerprint` in `db/index.ts`): an install 0.8.0 left at 69 is
 * the same schema as one this file makes, and a database this file made still opens under 0.8.0. The fingerprint is
 * the one `schemaFingerprint` gave 0.8.0's chain at 69 — what 0.8.0 stamped on a new database and on one it brought
 * from 68 alike — and `schema-fingerprint.test.ts` holds it.
 *
 * ## Only SQL
 *
 * A migration is SQL and nothing else. The chain had three that ran code after their SQL, to convert rows SQLite
 * could not; 0.8.0's rule is that a migration adds tables and features and brings no old form forward (owner,
 * 2026-10-20), so there is no place for one.
 */

import baseline from "./migrations/069_baseline.sql" with { type: "text" };
import missionBranch from "./migrations/070_mission_branch.sql" with { type: "text" };
import approvalClass from "./migrations/071_approval_class.sql" with { type: "text" };
import missionTold from "./migrations/072_mission_told.sql" with { type: "text" };
import missionSummary from "./migrations/073_mission_summary.sql" with { type: "text" };
import missionCounts from "./migrations/074_mission_counts.sql" with { type: "text" };
import sessionTokenHash from "./migrations/075_session_token_hash.sql" with { type: "text" };
import keptAcrossRestart from "./migrations/076_kept_across_restart.sql" with { type: "text" };
import daemonState from "./migrations/077_daemon_state.sql" with { type: "text" };
import knowledge from "./migrations/078_knowledge.sql" with { type: "text" };
import knowledgeEdges from "./migrations/079_knowledge_edges.sql" with { type: "text" };
import chatMessagesKey from "./migrations/080_chat_messages_key.sql" with { type: "text" };
import retryPromised from "./migrations/081_retry_promised.sql" with { type: "text" };
import resumeAsked from "./migrations/082_resume_asked.sql" with { type: "text" };
import conversationOpener from "./migrations/083_conversation_opener.sql" with { type: "text" };
import runSteps from "./migrations/084_run_steps.sql" with { type: "text" };
import roomAnswerer from "./migrations/085_room_answerer.sql" with { type: "text" };
import thingOwner from "./migrations/086_thing_owner.sql" with { type: "text" };
import watch from "./migrations/087_watch.sql" with { type: "text" };
import heldNoLongerAsked from "./migrations/088_held_no_longer_asked.sql" with { type: "text" };
import workForAnother from "./migrations/089_work_for_another.sql" with { type: "text" };
import missionTitle from "./migrations/090_mission_title.sql" with { type: "text" };
import deviceTokens from "./migrations/091_device_tokens.sql" with { type: "text" };
import missionPausedBy from "./migrations/092_mission_paused_by.sql" with { type: "text" };
import skillLearningSeen from "./migrations/093_skill_learning_seen.sql" with { type: "text" };
import factDirectOnly from "./migrations/094_fact_direct_only.sql" with { type: "text" };
import openDoor from "./migrations/095_open_door.sql" with { type: "text" };
import turnPublic from "./migrations/096_turn_public.sql" with { type: "text" };
import openDoorPerson from "./migrations/097_open_door_person.sql" with { type: "text" };
import retryAt from "./migrations/098_retry_at.sql" with { type: "text" };
import turnQuestion from "./migrations/099_turn_question.sql" with { type: "text" };
import memoryMessages from "./migrations/100_memory_messages.sql" with { type: "text" };
import missionAfter from "./migrations/101_mission_after.sql" with { type: "text" };
import missionFilesSend from "./migrations/102_mission_files_send.sql" with { type: "text" };
import activeArtifact from "./migrations/103_active_artifact.sql" with { type: "text" };
import usageEffort from "./migrations/104_usage_effort.sql" with { type: "text" };
import forwarded from "./migrations/105_forwarded.sql" with { type: "text" };
import artifactShares from "./migrations/106_artifact_shares.sql" with { type: "text" };
import sessionTitle from "./migrations/107_session_title.sql" with { type: "text" };
import sessionGivenTitle from "./migrations/108_session_given_title.sql" with { type: "text" };
import agentPins from "./migrations/109_agent_pins.sql" with { type: "text" };
import jobTitle from "./migrations/110_job_title.sql" with { type: "text" };
import signIns from "./migrations/111_sign_ins.sql" with { type: "text" };
import signInCircles from "./migrations/112_sign_in_circles.sql" with { type: "text" };
import missionNoAccept from "./migrations/113_mission_no_accept.sql" with { type: "text" };
import missionOpenedAgain from "./migrations/114_mission_opened_again.sql" with { type: "text" };
import missionGist from "./migrations/115_mission_gist.sql" with { type: "text" };
import missionWord from "./migrations/116_mission_word.sql" with { type: "text" };
import roomTopics from "./migrations/117_room_topics.sql" with { type: "text" };
import conversationPins from "./migrations/118_conversation_pins.sql" with { type: "text" };
import quotedMessages from "./migrations/119_quoted_messages.sql" with { type: "text" };
import appConnections from "./migrations/120_app_connections.sql" with { type: "text" };
import appKeyAgain from "./migrations/121_app_key_again.sql" with { type: "text" };
import missionByApp from "./migrations/122_mission_by_app.sql" with { type: "text" };
import appSignIn from "./migrations/123_app_sign_in.sql" with { type: "text" };
import missionCards from "./migrations/124_mission_cards.sql" with { type: "text" };
import appAccount from "./migrations/125_app_account.sql" with { type: "text" };
import missionCardAsks from "./migrations/126_mission_card_asks.sql" with { type: "text" };
import documentsReadAgain from "./migrations/127_documents_read_again.sql" with { type: "text" };
import draftBasedOn from "./migrations/128_draft_based_on.sql" with { type: "text" };
import accessNotFor from "./migrations/129_access_not_for.sql" with { type: "text" };
import accessKnownAs from "./migrations/130_access_known_as.sql" with { type: "text" };
import factMarks from "./migrations/131_fact_marks.sql" with { type: "text" };
import sessionKeys from "./migrations/132_session_keys.sql" with { type: "text" };
import chatMoves from "./migrations/133_chat_moves.sql" with { type: "text" };

export interface Migration {
  /** Parsed from the filename prefix, and what `user_version` is set to once applied. */
  version: number;
  /** The filename, for the log line and for the test that checks this list against the directory. */
  name: string;
  sql: string;
  /**
   * The fingerprint a database at this version holds, for a baseline folded from a chain this build no longer has —
   * the chain's, which `schemaFingerprint` returns for it and folds the migrations after it onto.
   */
  fingerprint?: number;
}

/**
 * Ordered by version. Forward-only, per TD-005 — there are no `down` migrations, because the
 * recovery path for a bad migration on a single-file database is to restore the file
 * (`nouride db restore`), and pretending otherwise builds a rollback nobody tests.
 */
export const MIGRATIONS: readonly Migration[] = [
  { version: 69, name: "069_baseline.sql", sql: baseline, fingerprint: -804988230 },
  { version: 70, name: "070_mission_branch.sql", sql: missionBranch },
  { version: 71, name: "071_approval_class.sql", sql: approvalClass },
  { version: 72, name: "072_mission_told.sql", sql: missionTold },
  { version: 73, name: "073_mission_summary.sql", sql: missionSummary },
  { version: 74, name: "074_mission_counts.sql", sql: missionCounts },
  { version: 75, name: "075_session_token_hash.sql", sql: sessionTokenHash },
  { version: 76, name: "076_kept_across_restart.sql", sql: keptAcrossRestart },
  { version: 77, name: "077_daemon_state.sql", sql: daemonState },
  { version: 78, name: "078_knowledge.sql", sql: knowledge },
  { version: 79, name: "079_knowledge_edges.sql", sql: knowledgeEdges },
  { version: 80, name: "080_chat_messages_key.sql", sql: chatMessagesKey },
  { version: 81, name: "081_retry_promised.sql", sql: retryPromised },
  { version: 82, name: "082_resume_asked.sql", sql: resumeAsked },
  { version: 83, name: "083_conversation_opener.sql", sql: conversationOpener },
  { version: 84, name: "084_run_steps.sql", sql: runSteps },
  { version: 85, name: "085_room_answerer.sql", sql: roomAnswerer },
  { version: 86, name: "086_thing_owner.sql", sql: thingOwner },
  { version: 87, name: "087_watch.sql", sql: watch },
  { version: 88, name: "088_held_no_longer_asked.sql", sql: heldNoLongerAsked },
  { version: 89, name: "089_work_for_another.sql", sql: workForAnother },
  { version: 90, name: "090_mission_title.sql", sql: missionTitle },
  { version: 91, name: "091_device_tokens.sql", sql: deviceTokens },
  { version: 92, name: "092_mission_paused_by.sql", sql: missionPausedBy },
  { version: 93, name: "093_skill_learning_seen.sql", sql: skillLearningSeen },
  { version: 94, name: "094_fact_direct_only.sql", sql: factDirectOnly },
  { version: 95, name: "095_open_door.sql", sql: openDoor },
  { version: 96, name: "096_turn_public.sql", sql: turnPublic },
  { version: 97, name: "097_open_door_person.sql", sql: openDoorPerson },
  { version: 98, name: "098_retry_at.sql", sql: retryAt },
  { version: 99, name: "099_turn_question.sql", sql: turnQuestion },
  { version: 100, name: "100_memory_messages.sql", sql: memoryMessages },
  { version: 101, name: "101_mission_after.sql", sql: missionAfter },
  { version: 102, name: "102_mission_files_send.sql", sql: missionFilesSend },
  { version: 103, name: "103_active_artifact.sql", sql: activeArtifact },
  { version: 104, name: "104_usage_effort.sql", sql: usageEffort },
  { version: 105, name: "105_forwarded.sql", sql: forwarded },
  { version: 106, name: "106_artifact_shares.sql", sql: artifactShares },
  { version: 107, name: "107_session_title.sql", sql: sessionTitle },
  { version: 108, name: "108_session_given_title.sql", sql: sessionGivenTitle },
  { version: 109, name: "109_agent_pins.sql", sql: agentPins },
  { version: 110, name: "110_job_title.sql", sql: jobTitle },
  { version: 111, name: "111_sign_ins.sql", sql: signIns },
  { version: 112, name: "112_sign_in_circles.sql", sql: signInCircles },
  { version: 113, name: "113_mission_no_accept.sql", sql: missionNoAccept },
  { version: 114, name: "114_mission_opened_again.sql", sql: missionOpenedAgain },
  { version: 115, name: "115_mission_gist.sql", sql: missionGist },
  { version: 116, name: "116_mission_word.sql", sql: missionWord },
  { version: 117, name: "117_room_topics.sql", sql: roomTopics },
  { version: 118, name: "118_conversation_pins.sql", sql: conversationPins },
  { version: 119, name: "119_quoted_messages.sql", sql: quotedMessages },
  { version: 120, name: "120_app_connections.sql", sql: appConnections },
  { version: 121, name: "121_app_key_again.sql", sql: appKeyAgain },
  { version: 122, name: "122_mission_by_app.sql", sql: missionByApp },
  { version: 123, name: "123_app_sign_in.sql", sql: appSignIn },
  { version: 124, name: "124_mission_cards.sql", sql: missionCards },
  { version: 125, name: "125_app_account.sql", sql: appAccount },
  { version: 126, name: "126_mission_card_asks.sql", sql: missionCardAsks },
  { version: 127, name: "127_documents_read_again.sql", sql: documentsReadAgain },
  { version: 128, name: "128_draft_based_on.sql", sql: draftBasedOn },
  { version: 129, name: "129_access_not_for.sql", sql: accessNotFor },
  { version: 130, name: "130_access_known_as.sql", sql: accessKnownAs },
  { version: 131, name: "131_fact_marks.sql", sql: factMarks },
  { version: 132, name: "132_session_keys.sql", sql: sessionKeys },
  { version: 133, name: "133_chat_moves.sql", sql: chatMoves },
];

/**
 * The schema 0.8.0 left, and the oldest this build starts on. A database below it is from before the floor: refused
 * at start, by `nouride db adopt` and by `nouride db restore` — "install 0.8.0 first" (`docs/DEPLOY.md` § The upgrade
 * window).
 */
export const FLOOR_SCHEMA = MIGRATIONS[0]!.version;
