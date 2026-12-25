/**
 * A slash command as Discord hands it over: an interaction, on a channel of its own beside the messages, which becomes
 * the envelope the same words typed as a message would have.
 */

import { ChannelType, type ChatInputCommandInteraction } from "discord.js";
import type { MessageEnvelope } from "@nouride/shared";
import { handleAlso } from "./envelope.ts";

/** The one option every slash command carries — see `syncCommands`. */
export const SLASH_ARGS = "args";

/**
 * The envelope a slash command becomes.
 *
 * `mentionsSelf`, because it is one. A Discord command belongs to the application that registered
 * it, so an interaction arriving here was aimed at *this* agent by name — the same thing a tag
 * means, expressed by the platform instead of by the person. Without it the message reaches a
 * channel agent that only answers when addressed and is dropped.
 *
 * `args` is the one option every command is registered with, so `/approve always` and
 * `/grants revoke <id>` survive the trip. Discord hands options as structured fields and the engine
 * parses a command out of a line of text, so they are joined back into the line the person would
 * have typed — one shape reaching the parser, from both surfaces.
 */
export function interactionEnvelope(interaction: ChatInputCommandInteraction, gatewayId: string): MessageEnvelope {
  const args = interaction.options.getString(SLASH_ARGS)?.trim();
  return {
    // The interaction's own id. Unique, and never collides with a message id, which matters because
    // the attachment index keys files by the id of the message that carried them.
    id: interaction.id,
    timestamp: interaction.createdTimestamp,
    gateway: "discord",
    gatewayId,
    chatId: interaction.channelId,
    chatType:
      interaction.channel?.type === ChannelType.DM
        ? "dm"
        : interaction.channel?.type === ChannelType.GroupDM
          ? "group"
          : "channel",
    senderId: interaction.user.id,
    ...handleAlso(interaction.user),
    senderName: interaction.member && "displayName" in interaction.member
      ? String(interaction.member.displayName)
      : interaction.user.username,
    text: args ? `/${interaction.commandName} ${args}` : `/${interaction.commandName}`,
    mentions: [],
    mentionsSelf: true,
    raw: interaction,
  };
}
